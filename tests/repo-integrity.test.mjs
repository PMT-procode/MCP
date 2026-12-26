import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Recursively collect files under `dir`, skipping generated/vendored trees. */
function walk(dir, { skip = [/node_modules/, /\.git/, /\.wrangler/, /coverage/] } = {}) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (skip.some((pattern) => pattern.test(full))) continue;
    if (entry.isDirectory()) out.push(...walk(full, { skip }));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const files = walk(root);
const relative = (file) => path.relative(root, file).split(path.sep).join("/");

test("every JSON file in the repo parses", () => {
  const jsonFiles = files.filter((file) => file.endsWith(".json") && !relative(file).startsWith("dist/"));
  assert.ok(jsonFiles.length >= 3, "found JSON files to validate");
  for (const file of jsonFiles) {
    const raw = readFileSync(file, "utf8");
    assert.doesNotThrow(() => JSON.parse(raw), `${relative(file)} is valid JSON`);
  }
});

test("every markdown link points at a real file", () => {
  const markdown = files.filter((file) => file.endsWith(".md"));
  assert.ok(markdown.length >= 10, "found documentation to validate");
  for (const file of markdown) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const [targetPath] = target.split("#");
      if (!targetPath || !/\.(md|svg|png|jpg|json|ts|mjs|lua|luau)$/i.test(targetPath)) continue;
      const resolved = path.resolve(path.dirname(file), targetPath);
      assert.ok(existsSync(resolved), `${relative(file)} links to missing ${targetPath}`);
    }
  }
});

test("package.json files/directories all exist", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  for (const entry of pkg.files) {
    const full = path.join(root, entry);
    assert.ok(existsSync(full), `package.json "files" entry ${entry} exists`);
  }
});

test("the TypeScript build emits a module for every source file", () => {
  const sources = files
    .filter((file) => file.startsWith(path.join(root, "src")) && file.endsWith(".ts"))
    .map(relative);
  assert.ok(sources.length > 50, "found source files");
  for (const source of sources) {
    const emitted = `dist/${source.slice("src/".length).replace(/\.ts$/, ".js")}`;
    assert.ok(existsSync(path.join(root, emitted)), `${source} builds to ${emitted}`);
  }
});

test("dist ships the served Luau loaders and dashboard assets", () => {
  for (const asset of [
    "connector.luau",
    "mobile-connector.luau",
    "mobile-probe.luau",
    "dist/http/assets/dashboard/index.html",
    "dist/shared/connector-snippet.mjs",
  ]) {
    assert.ok(statSync(path.join(root, asset)).isFile(), `${asset} is present`);
  }
});
