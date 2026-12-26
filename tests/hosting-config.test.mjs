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
  assert.match(docs, /Publish Directory/, "answers the static-site question");
  assert.match(docs, /openssl rand -hex 16/, "suggests a concrete token value");
  assert.match(docs, /unset\/empty = auth disabled/, "warns that empty means public");
  assert.match(docs, /Web Service/, "tells Render users which service type to pick");

  const cloudflareGuide = read("docs/setup-cloudflare.md");
  assert.match(cloudflareGuide, /Workers Paid/, "the Cloudflare guide states the plan requirement");
  assert.match(cloudflareGuide, /free-hosting\.md/, "cross-links the free alternatives");

  const readme = read("README.md");
  assert.match(readme, /docs\/free-hosting\.md/);
  assert.match(readme, /docs\/setup-ios-terminal\.md/, "link the iOS terminal guide");
});

test("the iOS terminal guide explains iSH honestly", () => {
  const guide = read("docs/setup-ios-terminal.md");
  assert.match(guide, /iSH/);
  assert.match(guide, /Illegal instruction/, "names the concrete failure");
  assert.match(guide, /Node\.js\s*(?:≥\s*)?18/, "states the runtime requirement");
  assert.match(guide, /Render/, "offers a working $0 path");
  assert.match(guide, /free-hosting\.md/, "cross-links the hosting guide");
  assert.doesNotMatch(guide, /npm install.{0,40}iSH.{0,40}success/i);
  assert.match(read("docs/free-hosting.md"), /setup-ios-terminal\.md/);
});

test("the Vietnamese quickstart matches the real endpoints and tools", () => {
  const guide = read("docs/quickstart-vi.md");
  assert.match(read("README.md"), /docs\/quickstart-vi\.md/, "linked from the README");
  assert.match(guide, /\/health/);
  assert.match(guide, /uptimeMs/, "documents the real health payload");
  assert.match(guide, /\/mobile-connector\.luau/);
  assert.match(guide, /getgenv\(\)\.MCP_AUTH_TOKEN/);
  assert.match(guide, /\/mcp\?token=/, "covers clients that cannot send headers");
  assert.match(guide, /\.well-known|OAuth/, "explains the Claude OAuth path");
  for (const tool of ["list-clients", "get-game-info", "execute", "remote-spy", "client-screenshot"]) {
    assert.match(guide, new RegExp(tool), `mentions ${tool}`);
  }
  assert.match(guide, /Node ≥ 18/, "keeps the runtime requirement");
  assert.match(guide, /LUÔN có ngoặc kép|luôn phải đặt trong ngoặc kép/, "warns about quoting the token");
});

test("the guard tests cover the files they claim to", () => {
  for (const file of ["render.yaml", "railway.toml", "docker-compose.yml", "docs/free-hosting.md"]) {
    assert.ok(existsSync(path.join(root, file)), `${file} exists`);
  }
});

test("the ChatGPT guide is honest about plans and the header limitation", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(read("README.md"), /docs\/chatgpt-connector\.md/);
  assert.match(guide, /Free \| \*\*No\*\*/, "says Free cannot add custom MCP servers");
  assert.match(guide, /web\*\*|web only|browser/i, "says it is web only");
  assert.match(guide, /can't send one|No custom `Authorization` header/, "explains ChatGPT cannot send a bearer header");
  assert.match(guide, /readOnlyHint/, "documents the annotation gate");
  assert.match(guide, /\/mcp\?token=/, "documents the no-auth fallback");
  assert.match(guide, /offline_access/, "documents the refresh-token requirement");
  assert.match(read("docs/quickstart-vi.md"), /chatgpt-connector\.md/);
});

test("the ChatGPT guide covers the Business workspace flow", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /Owner\/Admin/, "says who can create the plugin");
  assert.match(guide, /Create MCP plugin/);
  assert.match(guide, /dynamic tools/i);
  assert.match(guide, /Refresh/, "covers the frozen tool list");
  assert.match(guide, /Secure MCP Tunnel/);
  assert.match(guide, /Always ask/, "covers approval levels");
  assert.match(guide, /full MCP support including write tools/);
});

test("the ChatGPT guide explains why a plugin is not visible", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /can't see the plugin/);
  assert.match(guide, /Install\/Enable/, "names the install step");
  assert.match(guide, /Manage Legacy Apps\s*→\s*Drafts|Drafts → Publish/, "covers publishing drafts");
  assert.match(guide, /admin\.openai\.com/);
  assert.match(guide, /Dev\*\* label|Dev label/, "covers personal-settings plugins");
  assert.match(guide, /scripts\/check-connector\.mjs/, "points at the doctor script");
  assert.match(read("docs/quickstart-vi.md"), /check-connector\.mjs/);
});

test("the ChatGPT guide says where each kind of plugin appears", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /chatgpt\.com\/plugins/, "points at the plugins page");
  assert.match(guide, /Manage Legacy Apps → Enabled/, "covers the approved list");
  assert.match(guide, /Settings → Apps → Enabled Apps/, "covers personal legacy apps");
  assert.match(guide, /all four are empty/i, "explains the never-created case");
  assert.match(guide, /Hard reload|hard reload/i, "suggests a reload after publishing");
});

test("the ChatGPT guide recognises the mobile app catalogue trap", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /mobile app's plugin directory/);
  assert.match(guide, /Request Desktop Website/);
  assert.match(guide, /chatgpt\.com\/plugins/);
  assert.match(read("docs/quickstart-vi.md"), /Request Desktop Website/);
});

test("the ChatGPT guide explains cyber-policy refusals", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /cyber policy/);
  assert.match(guide, /safety classifier, not a connector failure/);
  assert.match(guide, /Trusted Access for Cyber/);
  assert.match(guide, /anticheat-bypass/);
  assert.match(guide, /<host>\/ai|`<host>\/ai`/, "offers the dashboard chat as the fallback");
  assert.match(read("docs/quickstart-vi.md"), /Quyền truy cập tin cậy/);
});

test("the server scope statement reaches the model through MCP instructions", () => {
  const source = read("src/bridge/mcp-transport.ts");
  assert.match(source, /## Scope and authorization/);
  assert.match(source, /attached from their own device/);
  assert.match(source, /no capability to reach other players/);
});

test("the quickstart ships a copy-paste loader with error reporting", () => {
  const guide = read("docs/quickstart-vi.md");
  assert.match(guide, /pcall\(function\(\)/, "wraps the loader so failures are visible");
  assert.match(guide, /nạp connector thất bại/, "prints a readable error");
  assert.match(guide, /\/mobile-connector\.luau/, "checks the served loader URL");
  assert.match(guide, /\[ \]|dính `\[ \]`/, "warns about markdown brackets in the URL");
});

test("readme and quickstart advertise the status surface", () => {
  const readme = read("README.md");
  assert.match(readme, /\/status/);
  assert.match(readme, /\/api\/diagnostics/);
  assert.match(readme, /bridge-diagnostics/);
  assert.match(readme, /no CDN|CDN-free/i);
  const quickstart = read("docs/quickstart-vi.md");
  assert.match(quickstart, /## 8\. Trang chẩn đoán/);
  assert.match(quickstart, /Internal error/);
});

test("docs cover run-flow and tool metrics", () => {
  const readme = read("README.md");
  assert.match(readme, /run-flow/);
  assert.match(readme, /p50\/p95/);
  const quickstart = read("docs/quickstart-vi.md");
  assert.match(quickstart, /Tool activity/);
  assert.match(quickstart, /`run-flow`/);
  assert.match(quickstart, /continueOnError/);
});

test("docs explain how to read MCP traffic", () => {
  const guide = read("docs/chatgpt-connector.md");
  assert.match(guide, /MCP traffic/);
  assert.match(guide, /session not found/);
  assert.match(guide, /trailing slash/);
  const quickstart = read("docs/quickstart-vi.md");
  assert.match(quickstart, /MCP traffic/);
  assert.match(quickstart, /không tới server/);
});
