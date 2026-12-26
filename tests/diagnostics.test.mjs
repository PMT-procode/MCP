import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { guardToolErrors, getRegisteredTools } from "../dist/tools/safe-register.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = 18200;
const baseUrl = `http://127.0.0.1:${port}`;
const token = "diagnostics-test-token";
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
  throw lastError || new Error("Timed out waiting for the diagnostics test server.");
}

function parseJsonRpc(body) {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  for (const line of trimmed.split("\n")) {
    if (line.startsWith("data:")) {
      try {
        return JSON.parse(line.slice(5).trim());
      } catch {
        // keep scanning
      }
    }
  }
  throw new Error(`unparseable JSON-RPC: ${body.slice(0, 160)}`);
}

test("guardToolErrors turns a thrown handler into a readable tool error", async () => {
  let captured;
  const fake = {
    registerTool(name, config, callback) {
      captured = { name, config, callback };
    },
  };
  guardToolErrors(fake);
  fake.registerTool("explode-tool", { annotations: { readOnlyHint: true } }, async () => {
    throw new Error("cannot read properties of undefined (reading 'placeId')");
  });
  const result = await captured.callback({});
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /`explode-tool` failed before it could answer/);
  assert.match(result.content[0].text, /reading 'placeId'/);
  assert.match(result.content[0].text, /no Roblox client is attached/);
  assert.ok(
    getRegisteredTools().some((tool) => tool.name === "explode-tool"),
    "the registry records every registration so diagnostics can report it",
  );
});

const server = spawn("node", ["dist/index.js", "--http"], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(port), MCP_AUTH_TOKEN: token },
  stdio: ["ignore", "pipe", "pipe"],
});

let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });

try {
  await waitForServer();

  const statusPage = await fetch(`${baseUrl}/status`);
  assert.equal(statusPage.status, 200);
  const html = await statusPage.text();
  assert.match(html, /Roblox MCP — bridge status/);
  assert.match(html, /\/api\/diagnostics/);
  assert.doesNotMatch(html, /cdnjs|fonts\.googleapis|unpkg|jsdelivr/i, "the status page must not need external assets");
  assert.match(html, /Auto-refresh/, "the page polls on its own");
  assert.match(html, /Tool activity/, "the page reports tool latency");
  assert.match(html, /MCP traffic/, "the page shows remote connector traffic");

  const unauth = await fetch(`${baseUrl}/api/diagnostics`);
  assert.equal(unauth.status, 401, "diagnostics expose client data and stay behind the token");

  const response = await fetch(`${baseUrl}/api/diagnostics`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  const diagnostics = await response.json();
  assert.equal(diagnostics.server.mode, "http");
  assert.equal(diagnostics.server.auth, "enabled");
  assert.equal(diagnostics.server.port, port);
  assert.ok(diagnostics.server.uptimeMs >= 0);
  assert.ok(diagnostics.server.memoryMb > 0);
  assert.equal(diagnostics.clients.count, 0);
  assert.deepEqual(diagnostics.clients.items, []);
  assert.equal(
    diagnostics.tools.readOnly + diagnostics.tools.write,
    diagnostics.tools.total,
    "every tool is classified exactly once",
  );
  assert.deepEqual(diagnostics.tools.unannotated, []);
  assert.ok(Array.isArray(diagnostics.errors.recent));
  assert.ok(diagnostics.mcp, "diagnostics report /mcp traffic");
  assert.equal(typeof diagnostics.mcp.sessions, "number");
  assert.ok(Array.isArray(diagnostics.mcp.recent));
  assert.ok(diagnostics.hints.some((hint) => /No Roblox client attached/.test(hint)));

  // The numbers must agree with what an MCP client sees.
  const init = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "diag-test", version: "1.0.0" } },
    }),
  });
  const sessionId = init.headers.get("mcp-session-id");
  const list = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  const tools = parseJsonRpc(await list.text()).result.tools;
  assert.equal(tools.length, diagnostics.tools.total, "diagnostics count matches tools/list");
  const readOnlyFromList = tools.filter((tool) => tool.annotations?.readOnlyHint === true).length;
  assert.equal(readOnlyFromList, diagnostics.tools.readOnly);

  const diagnosticsTool = tools.find((tool) => tool.name === "bridge-diagnostics");
  assert.ok(diagnosticsTool, "the bridge-diagnostics tool is registered");
  assert.equal(diagnosticsTool.annotations?.readOnlyHint, true);

  const call = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "bridge-diagnostics", arguments: {} },
    }),
  });
  const flowTool = tools.find((tool) => tool.name === "run-flow");
  assert.ok(flowTool, "run-flow is registered");
  assert.equal(flowTool.annotations?.readOnlyHint, false, "run-flow executes code, so it is a write tool");
  assert.ok(flowTool.inputSchema.properties.steps, "run-flow takes a steps array");

  // Trailing-slash clients must reach the MCP handler, not the plain route.
  const slashInit = await fetch(`${baseUrl}/mcp/?token=${token}`, {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 90,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "slash-test", version: "1.0.0" } },
    }),
  });
  assert.equal(slashInit.status, 200, "POST /mcp/ must not fall through to the plain-text route");

  const staleSession = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "mcp-session-id": "gone-forever" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 91, method: "tools/list", params: {} }),
  });
  assert.equal(staleSession.status, 404);
  const staleBody = await staleSession.json();
  assert.equal(staleBody.error.code, -32001, "a stale session is reported as 32001, not a crash");

  const callBody = parseJsonRpc(await call.text());
  const text = callBody.result.content.map((part) => part.text).join("\n");
  assert.match(text, /# Bridge diagnostics/);
  assert.match(text, /## Clients \(0\)/);
  assert.match(text, /## Tools: 33 registered/);
  assert.match(text, /## Tool activity:/);
  assert.match(text, /No Roblox client attached/);

  // A failing tool call must show up in the metrics that /status renders.
  const flow = await fetch(`${baseUrl}/mcp?token=${token}`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "run-flow", arguments: { steps: [{ label: "probe", code: "return 1" }] } },
    }),
  });
  const flowBody = parseJsonRpc(await flow.text());
  assert.equal(flowBody.result.isError, true, "run-flow without a client reports an error");
  const flowText = flowBody.result.content.map((part) => part.text).join("\n");
  assert.match(flowText, /# Flow: 1 step\(s\)/);
  assert.match(flowText, /## 1\. probe — FAILED/);
  assert.match(flowText, /No Roblox client connected/);

  const after = await (await fetch(`${baseUrl}/api/diagnostics`, { headers: { Authorization: `Bearer ${token}` } })).json();
  assert.ok(after.metrics.calls >= 2, "both tool calls are counted");
  assert.ok(after.metrics.errors >= 1, "the failing run-flow call is counted as an error");
  assert.ok(after.metrics.byTool.some((stat) => stat.tool === "run-flow" && stat.errors >= 1));
  assert.ok(after.metrics.recent.length >= 1);
  assert.equal(typeof after.metrics.p95Ms, "number");
  assert.ok(after.mcp.requests >= 3, "/mcp traffic is recorded for the status page");
  assert.ok(after.mcp.recent.some((entry) => entry.path === "/mcp/"), "the trailing-slash request is visible");
  assert.ok(after.mcp.recent.some((entry) => entry.status === 404 && entry.outcome === "client-error"));
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), sleep(2000)]);
  if (server.exitCode === null) server.kill("SIGKILL");
  if (process.exitCode && logs) console.error(logs);
}

test("diagnostics expose the build revision and detect a stale deployment", async () => {
  const { getBuildRevision, getBuildBranch } = await import("../dist/shared/build-info.js");
  assert.equal(typeof getBuildRevision(), "string");
  assert.ok(getBuildRevision().length > 0);
  assert.equal(typeof getBuildBranch(), "string");

  process.env.RENDER_GIT_COMMIT = "0123456789abcdef";
  try {
    assert.equal(getBuildRevision(), "0123456", "short sha for support screenshots");
  } finally {
    delete process.env.RENDER_GIT_COMMIT;
  }
});
