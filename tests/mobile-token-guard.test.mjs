import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the served mobile connector is in sync with its source", () => {
  assert.equal(read("mobile-connector.luau"), read("connector-src/mobile-connector.luau"));
});

test("the loader coerces a non-string MCP_AUTH_TOKEN and explains why", () => {
  const source = read("connector-src/mobile-connector.luau");
  assert.match(source, /type\(AuthToken\) ~= "string"/, "detects a numeric token");
  assert.match(source, /AuthToken = tostring\(AuthToken\)/, "stringifies it");
  assert.match(source, /leading zeros/, "explains the dropped leading zero");
  assert.match(source, /must be a string in quotes/, "tells the user what to fix");
});

test("the loader warns about short tokens on a public URL", () => {
  const source = read("connector-src/mobile-connector.luau");
  assert.match(source, /#AuthToken < 12/);
  assert.match(source, /auth token is short/);
});

test("documentation calls out the quoting trap", () => {
  const lua = read("connector-src/mobile-connector.luau");
  assert.match(lua, /04102012/);
  assert.match(read("docs/quickstart-vi.md"), /ngoặc kép/);
  assert.match(read("docs/free-hosting.md"), /loses the leading zero/);
});
