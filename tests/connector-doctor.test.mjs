import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = 18187;
const token = "doctor-test-token";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer() {
  let lastError;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await sleep(125);
  }
  throw lastError || new Error("Timed out waiting for the doctor test server.");
}

function runDoctor(args) {
  return new Promise((resolve) => {
    const child = spawn("node", ["scripts/check-connector.mjs", ...args], {
      cwd: projectRoot,
      env: { ...process.env, MCP_AUTH_TOKEN: "" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("exit", (code) => resolve({ code, stdout, stderr }));
  });
}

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

  const healthy = await runDoctor([`http://127.0.0.1:${port}`, token]);
  assert.equal(healthy.code, 0, `doctor should pass a healthy server:\n${healthy.stdout}\n${healthy.stderr}`);
  for (const expected of [
    "[ OK ] GET /health",
    "[ OK ] auth enabled",
    "[ OK ] protected-resource metadata",
    "[ OK ] offline_access advertised",
    "[ OK ] dynamic client registration",
    "[ OK ] MCP initialize",
    "[ OK ] tools/list",
    "[ OK ] readOnlyHint on every tool",
    "Ready: add",
  ]) {
    assert.match(healthy.stdout, new RegExp(expected.replace(/[[\]]/g, "\\$&")), `missing line: ${expected}`);
  }
  assert.match(healthy.stdout, /\[warn\] public HTTPS URL/, "warns that localhost is not reachable by connectors");

  const wrongToken = await runDoctor([`http://127.0.0.1:${port}`, "04102012"]);
  assert.equal(wrongToken.code, 1, "doctor must fail with a wrong token");
  assert.match(wrongToken.stdout, /\[FAIL\] MCP initialize — 401/);
  assert.match(wrongToken.stdout, /leading zeros and stray spaces/);

  const noToken = await runDoctor([`http://127.0.0.1:${port}`]);
  assert.equal(noToken.code, 0, "a token is optional for the metadata checks");
  assert.match(noToken.stdout, /skipping the MCP handshake/);
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), sleep(2000)]);
  if (server.exitCode === null) server.kill("SIGKILL");
  if (process.exitCode && logs) console.error(logs);
}
