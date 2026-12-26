import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MINIMUM_NODE_MAJOR, describeUnsupportedRuntime, nodeMajor } from "../dist/shared/runtime-guard.js";

const readSource = (relative) =>
  readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("supported Node versions pass the runtime guard", () => {
  for (const version of ["18.0.0", "20.20.2", "22.22.3", "24.1.0"]) {
    assert.equal(describeUnsupportedRuntime(version), null, `Node ${version} is supported`);
  }
  assert.equal(MINIMUM_NODE_MAJOR, 18);
});

test("old runtimes (iSH-class emulators) are rejected with a useful message", () => {
  for (const version of ["12.22.12", "14.21.3", "16.20.2"]) {
    const message = describeUnsupportedRuntime(version);
    assert.ok(message, `Node ${version} is rejected`);
    assert.match(message, /Node\.js 18\+ is required/);
    assert.match(message, /docs\/free-hosting\.md/, "points at the free hosting guide");
    assert.match(message, /iSH|emulator/, "explains the emulator cause");
  }
  assert.equal(nodeMajor("12.22.12"), 12);
  assert.match(describeUnsupportedRuntime("not-a-version"), /Could not parse/);
});

test("the server refuses to boot on an unsupported runtime", () => {
  const source = readSource("src/index.ts");
  assert.match(source, /describeUnsupportedRuntime\(\)/);
  assert.match(source, /process\.exit\(1\)/);

  const pkg = JSON.parse(readSource("package.json"));
  assert.match(pkg.engines?.node ?? "", />=\s*18/);
});
