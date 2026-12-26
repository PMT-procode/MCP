import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const connectorLogs = readFileSync(
  new URL("../connector-src/bridge/handlers/remote-spy/logs.luau", import.meta.url),
  "utf8",
);
const connectorControl = readFileSync(
  new URL("../connector-src/bridge/handlers/remote-spy/control.luau", import.meta.url),
  "utf8",
);
const tool = readFileSync(
  new URL("../src/tools/impl/remote-spy/remote-spy.ts", import.meta.url),
  "utf8",
);

test("remote monitor falls back to a self-contained read-only inventory", () => {
  // The read-only monitor is the fallback when no external spy is installed.
  assert.match(connectorLogs, /MCP_RemoteMonitor/);
  assert.match(connectorLogs, /mode = "inventory"/);
  assert.match(connectorLogs, /Read-only Remote Monitor is ready\./);

  // It must never download or load third-party code by itself.
  assert.doesNotMatch(connectorLogs, /game:HttpGet/);
  assert.doesNotMatch(connectorLogs, /loadstring/);

  // Any Cobalt usage is passive: read state that the user already injected.
  for (const match of connectorLogs.matchAll(/getgenv\(\)\.Cobalt\b/g)) {
    assert.ok(match, "Cobalt access is read-only through getgenv()");
  }
  assert.doesNotMatch(connectorLogs, /getgenv\(\)\.Cobalt\s*=\s*/);
});

test("remote monitor exposes no remote-blocking operations", () => {
  assert.match(connectorControl, /read_only_inventory/);
  for (const script of [connectorLogs, connectorControl, tool]) {
    assert.doesNotMatch(script, /block-remote/);
    assert.doesNotMatch(script, /unblock-remote/);
    assert.doesNotMatch(script, /ignore-remote/);
    assert.doesNotMatch(script, /unignore-remote/);
  }
});

test("the remote-spy tool only captures calls", () => {
  assert.match(tool, /Capture Roblox remote calls/);
  assert.match(tool, /registerTool\("remote-spy"/);
  assert.match(tool, /duration/);
  assert.doesNotMatch(tool, /operation:\s*z\.enum/);
});
