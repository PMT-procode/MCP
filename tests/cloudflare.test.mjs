import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  buildLoaderSnippet,
  normalizeBridgeUrl,
} from "../dist/shared/connector-snippet.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

test("cloudflare wrangler config wires the worker to a single container", () => {
  const jsonc = read("wrangler.jsonc")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  const config = JSON.parse(jsonc);

  assert.equal(config.main, "cloudflare/index.ts");
  assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);

  const [container] = config.containers;
  assert.equal(container.class_name, "McpContainer");
  assert.equal(container.image, "./Dockerfile");
  assert.equal(container.max_instances, 1);

  const [binding] = config.durable_objects.bindings;
  assert.equal(binding.name, "MCP_CONTAINER");
  assert.equal(binding.class_name, "McpContainer");

  assert.deepEqual(config.exports.McpContainer, {
    type: "durable-object",
    storage: "sqlite",
  });
});

test("cloudflare worker routes all traffic to one named container instance", () => {
  const worker = read("cloudflare/index.ts");
  assert.match(worker, /export class McpContainer extends Container/);
  assert.match(worker, /const CONTAINER_PORT = 16384;/);
  assert.match(worker, /defaultPort = CONTAINER_PORT;/);
  assert.match(worker, /getByName\(CONTAINER_INSTANCE\)/);
  assert.match(worker, /MCP_ALLOW_REMOTE_ADMIN: "true"/);
  assert.match(worker, /ROBLOX_MCP_HOME: "\/app\/data"/);
  // Secrets from the Worker environment are forwarded to the container.
  assert.match(worker, /MCP_AUTH_TOKEN: env\.MCP_AUTH_TOKEN/);
  assert.match(worker, /PUBLIC_BASE_URL: env\.PUBLIC_BASE_URL/);
});

test("container image builds the server and exposes the bridge port", () => {
  const dockerfile = read("Dockerfile");
  assert.match(dockerfile, /FROM node:/);
  assert.match(dockerfile, /ENV PORT=16384/);
  assert.match(dockerfile, /RUN npm run build/);
  assert.match(dockerfile, /EXPOSE 16384/);
  assert.match(dockerfile, /CMD \["node", "dist\/index\.js", "--http"\]/);
  // Build failures must fail the image build, never be masked.
  assert.doesNotMatch(dockerfile, /\|\| true/);

  const dockerignore = read(".dockerignore");
  assert.match(dockerignore, /^node_modules$/m);
  assert.match(dockerignore, /^dist$/m);
});

test("public HTTPS bridge URLs never gain the local bridge port", () => {
  assert.equal(
    normalizeBridgeUrl("https://roblox-mcp.example.workers.dev"),
    "roblox-mcp.example.workers.dev",
  );
  assert.equal(
    normalizeBridgeUrl("https://roblox-mcp.example.workers.dev/"),
    "roblox-mcp.example.workers.dev",
  );
  // Local/LAN bridges keep the historical host:16384 form.
  assert.equal(normalizeBridgeUrl("192.168.1.5"), "192.168.1.5:16384");
  assert.equal(normalizeBridgeUrl("localhost"), "localhost:16384");
  assert.equal(normalizeBridgeUrl(""), "localhost:16384");

  const publicLoader = buildLoaderSnippet("https://roblox-mcp.example.workers.dev");
  assert.match(publicLoader, /getgenv\(\)\.BridgeURL = "roblox-mcp\.example\.workers\.dev"/);
  assert.match(publicLoader, /game:HttpGet\("https:\/\/" \.\. bridgeUrl/);

  const lanLoader = buildLoaderSnippet("192.168.1.5");
  assert.match(lanLoader, /game:HttpGet\("http:\/\/" \.\. bridgeUrl/);
});

function runRemoteAdminProbe(env) {
  const moduleUrl = pathToFileURL(path.join(root, "dist/http/local-admin.js")).href;
  const script = `
    const { isAuthorizedLocalAdminRequest, canIssueLocalAdminToken, LOCAL_ADMIN_HEADER } =
      await import(${JSON.stringify(moduleUrl)});
    const remote = (headers = {}) => ({
      socket: { remoteAddress: "203.0.113.9" },
      headers: { host: "roblox-mcp.example.workers.dev", ...headers },
    });
    const results = {
      canIssue: canIssueLocalAdminToken(remote()),
      bearer: isAuthorizedLocalAdminRequest(remote({ authorization: "Bearer test-secret" })),
      bearerWrong: isAuthorizedLocalAdminRequest(remote({ authorization: "Bearer wrong" })),
      adminHeader: isAuthorizedLocalAdminRequest(remote({ [LOCAL_ADMIN_HEADER]: "test-secret" })),
      noToken: isAuthorizedLocalAdminRequest(remote()),
    };
    console.log(JSON.stringify(results));
  `;
  const childEnv = { ...process.env, ...env };
  if (!env.MCP_ALLOW_REMOTE_ADMIN) delete childEnv.MCP_ALLOW_REMOTE_ADMIN;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: root,
    encoding: "utf8",
    env: childEnv,
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split("\n").at(-1));
}

test("remote admin is authorized by MCP_AUTH_TOKEN only when explicitly enabled", () => {
  assert.deepEqual(
    runRemoteAdminProbe({ MCP_ALLOW_REMOTE_ADMIN: "true", MCP_AUTH_TOKEN: "test-secret" }),
    { canIssue: false, bearer: true, bearerWrong: false, adminHeader: true, noToken: false },
  );
  // Disabled (default): a remote Bearer token alone grants nothing.
  assert.deepEqual(runRemoteAdminProbe({ MCP_AUTH_TOKEN: "test-secret" }), {
    canIssue: false,
    bearer: false,
    bearerWrong: false,
    adminHeader: false,
    noToken: false,
  });
});
