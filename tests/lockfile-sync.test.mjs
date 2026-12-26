import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

import { parseJsonc } from "./helpers/jsonc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(root, relative), "utf8");

const packageJson = JSON.parse(read("package.json"));
const bunLock = parseJsonc(read("bun.lock"));
const npmLock = JSON.parse(read("package-lock.json"));
const bunWorkspace = bunLock.workspaces?.[""] ?? {};
const groups = ["dependencies", "devDependencies"];

function expected() {
  const out = new Map();
  for (const group of groups) {
    for (const [name, spec] of Object.entries(packageJson[group] ?? {})) {
      out.set(name, { spec, group });
    }
  }
  return out;
}

test("every dependency is pinned to an exact version", () => {
  // Cloudflare Workers Builds installs with bun while local/CI installs with
  // npm. Loose ranges let the two resolve different trees, which previously
  // pulled an MCP SDK without `keepAliveMs` and broke `tsc`.
  for (const [name, { spec }] of expected()) {
    assert.match(spec, /^\d+\.\d+\.\d+([+-][0-9A-Za-z.-]+)?$/, `${name} is pinned (got "${spec}")`);
  }
});

test("bun.lock workspace specifiers match package.json (--frozen-lockfile)", () => {
  for (const group of groups) {
    const fromLock = bunWorkspace[group] ?? {};
    const fromPackage = packageJson[group] ?? {};
    assert.deepEqual(
      Object.keys(fromLock).sort(),
      Object.keys(fromPackage).sort(),
      `bun.lock ${group} names match package.json (run \`bun install\` after editing package.json)`,
    );
    for (const [name, spec] of Object.entries(fromPackage)) {
      assert.equal(fromLock[name], spec, `bun.lock ${group} specifier for ${name} matches package.json`);
    }
  }
});

test("npm and bun resolve identical versions", () => {
  const bunPackages = bunLock.packages ?? {};
  for (const [name, { spec }] of expected()) {
    const bunEntry = bunPackages[name];
    assert.ok(Array.isArray(bunEntry), `bun.lock has a resolution entry for ${name}`);
    assert.equal(bunEntry[0], `${name}@${spec}`, `bun.lock resolves ${name} to the pinned version`);

    const npmEntry = npmLock.packages?.[`node_modules/${name}`];
    assert.ok(npmEntry, `package-lock.json has a resolution entry for ${name}`);
    assert.equal(npmEntry.version, spec, `package-lock.json resolves ${name} to the pinned version`);
  }
});

test("packageManager matches the committed bun lockfile format", () => {
  assert.match(packageJson.packageManager ?? "", /^bun@\d+\.\d+\.\d+$/);
  assert.equal(bunLock.lockfileVersion, 1);
  assert.equal(bunWorkspace.name, packageJson.name);
});
