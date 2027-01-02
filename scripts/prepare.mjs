#!/usr/bin/env node
/**
 * `prepare` hook.
 *
 * Runs on `npm install` / `npm ci` / `bun install` so a fresh clone (and every
 * CI deploy such as Cloudflare Workers Builds) already has `dist/` built.
 *
 * Deliberately plain Node + local binaries:
 *  - Bun rewrites `npm run …` inside lifecycle scripts to `bun run …`, which
 *    breaks in environments where `bun` is not on PATH.
 *  - Node is always available wherever this package can install.
 *
 * Never fails the install: if the toolchain is missing (for example
 * `--omit=dev`), it skips instead of bricking the install.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");

function run(args) {
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
}

if (!existsSync(tscBin)) {
  console.log("[prepare] TypeScript is not installed (production install) — skipping build.");
  process.exit(0);
}

try {
  run([path.join(root, "scripts", "clean-dist.mjs")]);
  run([tscBin, "-p", path.join(root, "tsconfig.json")]);
  run([path.join(root, "scripts", "copy-assets.mjs")]);
  console.log("[prepare] built dist/");
} catch (error) {
  // A failed build must not block dependency installation; CI runs
  // `npm run build` explicitly and will still fail there.
  console.warn("[prepare] build skipped:", error instanceof Error ? error.message : error);
}
