import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = 18186;
const baseUrl = `http://127.0.0.1:${port}`;
const token = "annotation-test-token";

const READ_ONLY_TOOLS = [
  "list-clients",
  "get-client-capabilities",
  "get-connector-health",
  "get-loadstring",
  "get-session-alerts",
  "get-game-info",
  "get-player-state",
  "get-descendants-tree",
  "get-script-content",
  "script-grep",
  "search-instances",
  "semantic-search-scripts",
  "get-console-output",
  "get-game-guis",
  "get-ai-script-context",
  "scan-anticheat",
  "find-game-systems",
  "trace-game-activity",
  "client-screenshot",
];

const WRITE_TOOLS = [
  "execute",
  "execute-file",
  "get-data-by-code",
  "set-active-client",
  "remote-spy",
  "click-button",
  "type-text-box",
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer() {
  let lastError;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await sleep(125);
  }
  throw lastError || new Error("Timed out waiting for the annotation test server.");
}

function parseJsonRpc(body) {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const dataLines = trimmed
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
  for (const line of dataLines) {
    try {
      return JSON.parse(line);
    } catch {
      // keep looking
    }
  }
  throw new Error(`Could not parse a JSON-RPC response from: ${body.slice(0, 200)}`);
}

const server = spawn("node", ["dist/index.js", "--http"], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(port), MCP_AUTH_TOKEN: token, PUBLIC_BASE_URL: "" },
  stdio: ["ignore", "pipe", "pipe"],
});

let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });

try {
  await waitForServer();

  const initialize = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "tool-annotation-test", version: "1.0.0" },
      },
    }),
  });
  assert.equal(initialize.status, 200);
  const sessionId = initialize.headers.get("mcp-session-id");

  const listResponse = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  assert.equal(listResponse.status, 200);
  const tools = parseJsonRpc(await listResponse.text()).result.tools;
  assert.ok(Array.isArray(tools) && tools.length > 10, "tools/list returns the tool registry");

  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  // ChatGPT only runs tools marked readOnlyHint without a confirmation prompt, and
  // read/fetch-only plans can ONLY use tools that carry the hint.
  for (const name of READ_ONLY_TOOLS) {
    const tool = byName.get(name);
    assert.ok(tool, `${name} is registered`);
    assert.equal(tool.annotations?.readOnlyHint, true, `${name} must declare readOnlyHint: true`);
  }
  for (const name of WRITE_TOOLS) {
    const tool = byName.get(name);
    assert.ok(tool, `${name} is registered`);
    assert.equal(tool.annotations?.readOnlyHint, false, `${name} must declare readOnlyHint: false`);
  }
  for (const tool of tools) {
    assert.equal(
      typeof tool.annotations?.readOnlyHint,
      "boolean",
      `${tool.name} must declare annotations.readOnlyHint so clients can gate write actions`,
    );
  }

  const protectedResource = await (await fetch(`${baseUrl}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.ok(
    protectedResource.scopes_supported.includes("offline_access"),
    "ChatGPT requires offline_access to be advertised or it may drop the connection on token expiry",
  );

  const metadata = await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)).json();
  assert.ok(metadata.scopes_supported.includes("offline_access"));
  assert.ok(metadata.grant_types_supported.includes("refresh_token"));
  assert.ok(metadata.registration_endpoint, "dynamic client registration is what ChatGPT uses");

  console.log("Tool annotation + ChatGPT compatibility test passed.");
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), sleep(2000)]);
  if (server.exitCode === null) server.kill("SIGKILL");
  if (process.exitCode && logs) console.error(logs);
}
