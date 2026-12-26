import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(root, relative), "utf8");

const render = read("render.yaml");
const railway = read("railway.toml");
const compose = read("docker-compose.yml");
const docs = read("docs/free-hosting.md");

test("Render blueprint deploys the same image and probes /health", () => {
  assert.match(render, /runtime: docker/);
  assert.match(render, /dockerfilePath: \.\/Dockerfile/);
  assert.match(render, /plan: free/, "Render's free plan stays available");
  assert.match(render, /healthCheckPath: \/health/);
  assert.match(render, /key: MCP_AUTH_TOKEN/);
  assert.ok(!/\|\| true/.test(render), "build failures are not swallowed");
});

test("Railway config builds the Dockerfile and probes /health", () => {
  assert.match(railway, /builder = "DOCKERFILE"/);
  assert.match(railway, /dockerfilePath = "Dockerfile"/);
  assert.match(railway, /healthcheckPath = "\/health"/);
  assert.match(railway, /startCommand = "node dist\/index\.js --http"/);
});

test("docker-compose self-hosting mirrors the container contract", () => {
  assert.match(compose, /dockerfile: Dockerfile/);
  assert.match(compose, /"16384:16384"/);
  assert.match(compose, /MCP_AUTH_TOKEN/);
  assert.match(compose, /\/health/, "healthcheck hits the unauthenticated probe");
  assert.match(compose, /restart: unless-stopped/);
});

test("free hosting is documented and honest about paid Containers", () => {
  assert.ok(existsSync(path.join(root, "docs/free-hosting.md")));
  assert.match(docs, /Cloudflare Tunnel/);
  assert.match(docs, /Render/);
  assert.match(docs, /Cloudflare Containers are not free/);
  assert.match(docs, /MCP_AUTH_TOKEN/, "warns about public URLs");

  const cloudflareGuide = read("docs/setup-cloudflare.md");
  assert.match(cloudflareGuide, /Workers Paid/, "the Cloudflare guide states the plan requirement");
  assert.match(cloudflareGuide, /free-hosting\.md/, "cross-links the free alternatives");

  const readme = read("README.md");
  assert.match(readme, /docs\/free-hosting\.md/);
});

test("the guard tests cover the files they claim to", () => {
  for (const file of ["render.yaml", "railway.toml", "docker-compose.yml", "docs/free-hosting.md"]) {
    assert.ok(existsSync(path.join(root, file)), `${file} exists`);
  }
});
