import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

import { parseJsonc } from "./helpers/jsonc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

const wrangler = parseJsonc(read("wrangler.jsonc"));
const workerSource = read("cloudflare/src/index.ts");
const dockerfile = read("Dockerfile");
// Flatten line continuations so ENV blocks can be asserted as one line.
const dockerfileFlat = dockerfile.replace(/\\\r?\n\s*/g, " ");
const dockerignore = read(".dockerignore");
const packageJson = JSON.parse(read("package.json"));

const container = wrangler.containers?.[0] ?? {};

test("wrangler.jsonc describes a complete Cloudflare Containers deployment", () => {
  // Workers Builds overrides the name with the connected Worker's name, so any
  // valid Worker name is acceptable — it just has to be a legal identifier.
  assert.match(wrangler.name, /^[a-z0-9][a-z0-9-]{1,62}$/);
  assert.equal(wrangler.main, "cloudflare/src/index.ts");
  assert.ok(existsSync(path.join(root, wrangler.main)), "Worker entry point exists");
  assert.match(wrangler.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(
    new Date(wrangler.compatibility_date) >= new Date("2025-01-01"),
    "compatibility date is recent enough for Containers",
  );

  assert.equal(wrangler.containers.length, 1, "exactly one container application");
  assert.equal(container.class_name, "RobloxMcpContainer");
  assert.equal(container.scheduling_policy, "durable_object");

  const dockerfilePath = container.images?.base?.dockerfile;
  assert.ok(dockerfilePath, "container image points at a Dockerfile");
  assert.ok(existsSync(path.join(root, dockerfilePath)), "image Dockerfile exists");
  assert.equal(container.images.base.build_context, ".");

  const binding = wrangler.durable_objects.bindings.find(
    (entry) => entry.class_name === container.class_name,
  );
  assert.ok(binding, "Durable Object binding for the container class");
  assert.equal(binding.name, "ROBLOX_MCP");

  const exported = wrangler.exports[container.class_name];
  assert.ok(exported, "Durable Object is exported");
  assert.equal(exported.type, "durable-object");
  assert.equal(exported.storage, "sqlite");
  assert.equal(exported.container, container.name, "export attaches the container application");

  assert.equal(wrangler.migrations, undefined, "exports and migrations cannot be combined");
});

test("the Worker forwards traffic to one stateful container", () => {
  assert.match(workerSource, /export const CONTAINER_PORT = 16384;/);
  assert.match(workerSource, /idFromName\(BRIDGE_OBJECT_NAME\)/);
  assert.match(workerSource, /getTcpPort\(CONTAINER_PORT\)\.fetch/);
  assert.match(workerSource, /container\.images\.base/);
  assert.match(workerSource, /container\.start\(/);
  assert.match(workerSource, /setInactivityTimeout/);
  assert.match(workerSource, /enableInternet: true/, "the bridge needs egress for AI and decompiler providers");

  // Readiness uses the unauthenticated health route so auth tokens are not needed.
  assert.match(workerSource, /http:\/\/container\/health/);

  // The public hostname and TLS scheme must survive the Worker hop, otherwise
  // OAuth metadata and loader URLs point at the internal container host.
  assert.match(workerSource, /x-forwarded-proto", "https"/);
  assert.match(workerSource, /x-forwarded-host/);
  assert.doesNotMatch(workerSource, /url\.host = "container"/);
  assert.doesNotMatch(workerSource, /headers\.delete\("host"\)/);

  // Secrets are opt-in forwarded, never inlined.
  assert.match(workerSource, /CONTAINER_ENV_KEYS/);
  const inlinedSecrets = workerSource.match(/(sk-[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{20,})/g);
  assert.equal(inlinedSecrets, null, "no credentials are committed to the Worker");
});

test("the runtime image stays lean", () => {
  // Build-only tooling must not land in the deployed image: no devDependencies
  // in `dependencies`, and the image installs with --omit=dev.
  for (const buildOnly of ["@opentui/core", "typescript", "wrangler", "@cloudflare/workers-types"]) {
    assert.equal(packageJson.dependencies[buildOnly], undefined, `${buildOnly} is not a runtime dependency`);
    assert.ok(packageJson.devDependencies[buildOnly], `${buildOnly} is a devDependency`);
  }
  assert.match(dockerfileFlat, /npm ci --omit=dev/);
  assert.match(dockerfileFlat, /FROM node:22-slim AS build/);
  assert.match(dockerfileFlat, /FROM node:22-slim AS runtime/);
  assert.doesNotMatch(dockerfileFlat, /FROM node:22-slim AS runtime[^]*?COPY \. \./, "source tree is not copied into the runtime stage");
});

test("the runtime port, image port, and probes agree", () => {
  const port = Number(workerSource.match(/CONTAINER_PORT = (\d+)/)[1]);
  assert.equal(port, 16384);
  assert.match(dockerfileFlat, new RegExp(`ENV[^\\n]*PORT=${port}`), "Dockerfile exports the same PORT");
  assert.match(dockerfile, new RegExp(`EXPOSE ${port}`));
  assert.match(dockerfile, /dist\/index\.js", "--http"/, "container starts in HTTP mode");
  assert.match(dockerfile, /\/health/, "image healthcheck uses /health");
  assert.ok(!/copy-assets\.mjs 2>\/dev\/null \|\| true/.test(dockerfile), "build failures are not swallowed");
  for (const artifact of ["connector.luau", "mobile-connector.luau", "mobile-probe.luau"]) {
    assert.match(dockerfile, new RegExp(artifact.replace(".", "\\.")), `image ships ${artifact}`);
  }
});

test(".dockerignore keeps the image lean and secret-free", () => {
  for (const entry of ["node_modules", ".git", ".env", ".dev.vars", "dist"]) {
    assert.match(dockerignore, new RegExp(`^${entry.replace(".", "\\.")}$`, "m"));
  }
});

test("npm exposes Cloudflare deploy, typecheck, and check scripts", () => {
  assert.match(packageJson.scripts["cf:deploy"], /wrangler deploy/);
  assert.match(packageJson.scripts["cf:dev"], /wrangler dev/);
  assert.equal(packageJson.scripts["cf:typecheck"], "tsc -p cloudflare/tsconfig.json");
  assert.match(packageJson.scripts["cf:check"], /tests\/cloudflare-config\.test\.mjs/);
  assert.ok(packageJson.files.includes("wrangler.jsonc"));
  assert.ok(packageJson.files.includes("cloudflare"));
  assert.ok(packageJson.devDependencies.wrangler, "wrangler is a dev dependency");
  assert.ok(packageJson.devDependencies["@cloudflare/workers-types"]);
});

test("the manual deploy workflow stays opt-in and uses your own token", () => {
  const workflow = read(".github/workflows/cloudflare-deploy.yml");
  assert.match(workflow, /^\s*workflow_dispatch:/m, "manual trigger only");
  assert.doesNotMatch(workflow, /^\s{2}push:/m, "no automatic deploy on push");
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.match(workflow, /wrangler containers list/, "preflights the Containers entitlement");
  assert.match(workflow, /command: deploy --config wrangler\.jsonc/);
  assert.match(workflow, /npm run test:node/, "tests before shipping");
  assert.match(workflow, /\/health/, "smoke tests the deployed Worker");
  assert.match(read("docs/setup-cloudflare.md"), /Deploy from GitHub Actions/);
});

test("the Cloudflare guide is documented and linked", () => {
  const guide = read("docs/setup-cloudflare.md");
  assert.match(guide, /npm run cf:deploy/);
  assert.match(guide, /npm run cf:secret/);
  assert.match(guide, /\/mcp/);
  assert.match(guide, /mobile-connector\.luau/);
  assert.match(guide, /cloudflared tunnel/);
  assert.ok(existsSync(path.join(root, "cloudflare/tsconfig.json")));
  assert.match(read("README.md"), /docs\/setup-cloudflare\.md/);
});

test("/health answers without leaking client or token data", async () => {
  const { GET } = await import("../dist/http/routes/health.js");
  const chunks = [];
  const res = {
    statusCode: 0,
    headers: {},
    writeHead(code, headers) {
      this.statusCode = code;
      this.headers = headers ?? {};
      return this;
    },
    end(body) {
      if (body) chunks.push(String(body));
    },
  };
  await GET({ method: "GET", url: "/health", headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["Cache-Control"], "no-store");
  const body = JSON.parse(chunks.join(""));
  assert.equal(body.status, "ok");
  assert.equal(body.role, "primary");
  assert.ok(typeof body.uptimeMs === "number");
  assert.ok(!("clients" in body));
  assert.ok(!("token" in body));
  assert.deepEqual(Object.keys(body).sort(), ["auth", "role", "startedAt", "status", "uptimeMs"]);
});

test("every Cloudflare docs link resolves", () => {
  const linkPattern = /\]\(([^)\s]+\.md)\)/g;
  const sources = ["README.md", "docs/setup-cloudflare.md", "docs/setup-ios-cloud.md", "docs/setup-mobile.md", "docs/setup-mobile-only.md"];
  for (const source of sources) {
    const text = read(source);
    for (const match of text.matchAll(linkPattern)) {
      const target = match[1];
      if (target.startsWith("http") || target.startsWith("#")) continue;
      const base = source.startsWith("docs/") ? path.join(root, "docs") : root;
      const resolved = path.resolve(base, target);
      assert.ok(existsSync(resolved), `${source} links to missing ${target}`);
    }
  }
});
