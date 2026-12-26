# Cloudflare Hosting Guide

> Run the Roblox MCP bridge on Cloudflare. Your Roblox executor, the dashboard, and your AI client (Claude, ChatGPT, Codex, Cursor, …) all reach the same public HTTPS URL — no PC, port forwarding, or ngrok required.

```
                    ┌──────────────────────────── Cloudflare edge ────────────────────────────┐
   Claude / MCP ────▶  Worker  (cloudflare/src/index.ts)                                    │
   Dashboard    ────▶    │  forwards every request, keeps one warm instance                │
   Roblox       ────▶    ▼                                                                   │
                    ┌──────────────────────────────────────────────────────────────────────┐
                    │  Container: node dist/index.js --http   (this repo's Dockerfile)     │
                    │  /mcp  /health  /poll  /register  /mobile-connector.luau  /dashboard │
                    └──────────────────────────────────────────────────────────────────────┘
                    └──────────────────────────────────────────────────────────────────────────┘
```

## Cost

**Cloudflare Containers are not free** — they require the Workers Paid plan
($5/month per account; includes 25 GiB-hours of memory, 375 vCPU-minutes and
200 GB-hours of disk per month, billed per 10 ms while an instance runs).
**Cloudflare Tunnel is free** and runs the same code on your own device.

Need $0? See the [Free Hosting Guide](free-hosting.md) — Tunnel, Render free tier,
`docker compose up`, or an always-free VM. If you only have an iPhone, read the
[iOS Terminal Guide](setup-ios-terminal.md): iSH cannot host the bridge (Node.js
12-14 only), so use Render or SSH into a free VM. The rest of this page assumes the
paid Containers path.

## Pick a hosting mode

| Mode | What runs where | Feature parity | Cost | Use it when |
| --- | --- | --- | --- | --- |
| **Cloudflare Containers** (recommended) | This Docker image runs on Cloudflare; the Worker is a thin front door | **100%** — WebSockets, decompiler, script cache, dashboard, AI chat | Workers Paid plan + container usage | You want a URL that is always up and independent of your PC or phone |
| **Cloudflare Tunnel** | The bridge runs on your PC/Termux; `cloudflared` publishes it through the Cloudflare edge | **100%** (same process you already run locally) | Free (quick tunnels) / free with a domain | You already run the server locally and only need HTTPS |
| **Workers only (no container)** | Nothing but Workers/DO code | Not supported | — | See [why](#why-workers-only-is-not-supported) |

Both supported modes serve exactly the same routes:

| Route | Purpose |
| --- | --- |
| `/mcp` | MCP Streamable HTTP endpoint for AI clients |
| `/health` | Unauthenticated liveness probe (`{"status":"ok"}`) |
| `/mobile-connector.luau` | Roblox executor loader script |
| `/poll`, `/register`, `/respond` | Roblox relay (HTTP polling fallback) |
| `/` | Dashboard |
| `/ai` | Built-in AI chat |

---

## Mode 1 — Cloudflare Containers (recommended, 100% of features)

The bridge needs `node:http`, `node:fs`, `node:net`, long-lived SSE/WebSocket
connections, and one shared in-memory state. That is exactly what a Cloudflare
Container gives you: your image, your Node runtime, Cloudflare's edge in front.

### Requirements

- Node.js ≥ 20 (this repo already requires it)
- A Cloudflare account on the **Workers Paid** plan (Containers are billed on top of the plan)
- **Docker running locally** — `wrangler` builds and pushes the image from your machine
- Image architecture **`linux/amd64`**

> Runtime dependencies are **pinned to exact versions** and `bun.lock` /
> `package-lock.json` are kept in sync (`tests/lockfile-sync.test.mjs`). This is
> required because Cloudflare Workers Builds installs with
> `bun install --frozen-lockfile` while local installs use npm; floating ranges
> previously resolved two different MCP SDK versions and broke the TypeScript
> build. Bump pins deliberately and regenerate **both** lockfiles:
> `npm install && bun install`.

### 1. Install and build

```bash
npm ci --ignore-scripts
npm run build
```

### 2. Sign in to Cloudflare

```bash
npx wrangler login
```

### 3. Set the auth token (do this before exposing the URL)

```bash
npm run cf:secret        # prompts for MCP_AUTH_TOKEN, e.g. openssl rand -hex 32
```

`MCP_AUTH_TOKEN` protects `/mcp`, `/poll`, `/register`, `/respond`, and the
`/api/*` routes. Without it the dashboard and relay are open to anyone with the
URL, so always set one for cloud deployments.

Optional non-secret settings live in the `vars` block of `wrangler.jsonc`:

| Var | Default | Meaning |
| --- | --- | --- |
| `CONTAINER_INSTANCE_TYPE` | `basic` | `lite` (cheapest), `basic`, `standard-1` … `standard-4` |
| `CONTAINER_IDLE_TIMEOUT_MS` | `3600000` | How long the container stays warm after the last request (min `60000`) |

Other supported secrets are forwarded to the container unchanged:
`PUBLIC_BASE_URL`, `CUSTOM_AI_API_KEY`, `CUSTOM_AI_BASE_URL`, `CUSTOM_AI_MODEL`,
`DEEPSEEK_API_KEY`, `ROBLOX_MCP_SERVER_NAME`, `HTTP_POLL_TIMEOUT_MS`, and the
rest of the `CUSTOM_AI_*` family. Anything not on that list stays in the Worker.

```bash
npx wrangler secret put CUSTOM_AI_API_KEY --config wrangler.jsonc
```

### 3b. Preflight the Containers entitlement

Containers are a separate capability on the account, and `wrangler deploy` checks
it with `/accounts/<account-id>/containers/me`. Run the same check locally:

```bash
npx wrangler whoami          # account id + token scopes
npx wrangler containers list # must succeed
```

If `containers list` fails (403/401, or `A request to the Cloudflare API
(/accounts/…/containers/me) failed`), the deploy will fail the same way, even
though the Worker and the Docker image build fine. Fix it before deploying:

1. The account must be on the **Workers Paid** plan, and Containers must be
   enabled for it — open **Workers & Pages → Containers** in the dashboard once.
2. If you deploy from CI/Workers Builds, the build's internal token may not carry
   the Containers scope. Deploy from your own machine with an API token that has:
   *Account* → **Workers Containers: Edit**, **Workers Scripts: Edit**,
   **Account Settings: Read**, plus **Workers R2 Storage: Edit** and
   **Durable Objects: Edit**:

   ```bash
   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npm run cf:deploy
   ```

3. Alternatively, create the Container application once from a machine that has
   Docker (`npm run cf:deploy`), and keep Git-connected builds for Worker-only
   changes afterwards.

### 4. Deploy

```bash
npm run cf:deploy        # wrangler deploy --config wrangler.jsonc
```

The first deploy builds the image with Docker (a few minutes); later deploys
reuse the cached layers. When it finishes, Wrangler prints the Worker URL:

```
https://roblox-mcp.<your-subdomain>.workers.dev
```

### 5. Verify

```bash
curl https://roblox-mcp.<your-subdomain>.workers.dev/health
# {"status":"ok","role":"primary","startedAt":…,"uptimeMs":…,"auth":"enabled"}

curl https://roblox-mcp.<your-subdomain>.workers.dev/__cloudflare/health
# Worker-level probe; does not boot the container

npm run cf:containers    # wrangler containers list — shows instance + image status
npm run cf:tail          # live Worker + container logs
```

The dashboard is at `https://roblox-mcp.<your-subdomain>.workers.dev/`.
The first request after a cold start waits for the container to boot (usually
10–30 s on `basic`); later requests are warm.

### 6. Connect Roblox

In your executor (Android/iOS/PC):

```lua
getgenv().BridgeURL = "roblox-mcp.<your-subdomain>.workers.dev"
getgenv().MCP_AUTH_TOKEN = "your-token"
loadstring(game:HttpGet("https://roblox-mcp.<your-subdomain>.workers.dev/mobile-connector.luau"))()
```

The loader uses HTTPS automatically and falls back to HTTP polling when an
executor has no WebSocket support — both work through Cloudflare.

### 7. Connect your AI client

- **Claude (web/mobile):** Settings → Connectors → Add custom connector →
  URL `https://roblox-mcp.<your-subdomain>.workers.dev/mcp`, then authorize with
  your `MCP_AUTH_TOKEN`. See [Claude Remote Connector](claude-connector.md).
- **Claude Code / Cursor / Codex / Windsurf:** point the HTTP MCP entry at the
  same `/mcp` URL, with `Authorization: Bearer <MCP_AUTH_TOKEN>` if your client
  needs a static header.

### 8. Custom domain (optional but recommended)

1. Cloudflare dashboard → **Workers & Pages** → `roblox-mcp` → **Settings** →
   **Domains & Routes** → **Add custom domain** (for example
   `mcp.example.com`). The DNS record is created for you because the zone is
   already on Cloudflare.
2. Optionally set `PUBLIC_BASE_URL=https://mcp.example.com` as a secret so
   OAuth metadata and the printed loader use your domain.
3. Lock the dashboard down with **Cloudflare Access** (Zero Trust → Access →
   Applications → Self-hosted) on `/` and `/ai`, and leave `/mcp`, `/poll`,
   `/register`, `/respond`, `/health`, and the `.luau` loaders public so Roblox
   and your AI client can reach them.

### Deploying from Git (Workers Builds)

Instead of deploying from your machine you can let Cloudflare build on every
push: **Workers & Pages → `roblox-mcp` → Settings → Build → Connect Git**. The
repository is already set up for it.

| Setting | Value |
| --- | --- |
| Production branch | the branch you deploy from (for example `main`) |
| Build command | leave empty or `npm run build` (Wrangler bundles the Worker; the container image is built by the Dockerfile) |
| Deploy command | `npx wrangler deploy` |
| Root directory | repository root |

What the build environment does, and why it works here:

1. Reads `packageManager: bun@…` and installs Bun, then runs
   `bun install --frozen-lockfile` — so `bun.lock` **must** be committed and in
   sync with `package.json` (enforced by `tests/lockfile-sync.test.mjs` and CI).
2. Runs the deploy command, which builds the `linux/amd64` image from
   `./Dockerfile` and attaches it to the Durable Object.

> **Name mismatch warning.** Wrangler prints
> `Failed to match Worker name … CI system expected "<name>"` when `name` in
> `wrangler.jsonc` differs from the Worker you connected. The build continues
> (Cloudflare overrides the name) but you can silence it by renaming the key.
>
> **If the image step itself fails** (`The Docker CLI is needed to build the
> configured image`), push the image from a machine that has Docker and pin the
> digest so Git builds only ship Worker code:
>
> ```bash
> docker build --platform linux/amd64 -t roblox-mcp:latest .
> npx wrangler containers push roblox-mcp:latest
> npx wrangler containers images list    # copy the pushed digest
> ```
>
> ```jsonc
> "images": {
>   "base": { "image": "<account-id>/roblox-mcp@sha256:<digest>" }
> }
> ```
>
> Re-run the push and update the digest whenever the bridge code changes.
3. Secrets (`MCP_AUTH_TOKEN`, AI keys) are **not** read from Git; add them once
   with `npm run cf:secret` / `npx wrangler secret put …`, or in the dashboard
   under the Worker's **Settings → Variables and Secrets**.

If the build log shows `error: lockfile had changes, but lockfile is frozen`,
run `npm install && bun install` locally, commit **both** lockfiles, and push
again — the check test above fails before Cloudflare does.

### Deploy from GitHub Actions (your own token)

Workers Builds deploys with Cloudflare's internal CI token. If the deploy stops at
the Containers entitlement check (`/accounts/<id>/containers/me`), run the same
deploy from GitHub Actions with a token you control — the repository ships
`.github/workflows/cloudflare-deploy.yml` for exactly that.

1. Create an API token (**My Profile → API Tokens → Create Token → Custom**) with:
   *Account* → **Workers Containers: Edit**, **Workers Scripts: Edit**,
   **Account Settings: Read**, **Durable Objects: Edit**, **Workers R2 Storage: Edit**.
2. Add repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
   (`npx wrangler whoami`), and optionally `CLOUDFLARE_WORKER_URL`
   (for example `https://mcp.<your-subdomain>.workers.dev`) for the smoke test.
3. **Actions → Deploy to Cloudflare → Run workflow**, type `deploy`, run it.

The job installs, builds, runs the test suite and the Worker type-check, verifies
the Containers entitlement with `wrangler containers list`, builds the image with
Docker on the runner, deploys, and then polls `/health` until the container
answers. Worker secrets are still managed in Cloudflare (`npm run cf:secret`).

### Redeploying and housekeeping

```bash
npm run cf:deploy                  # ship code or Dockerfile changes
npm run cf:tail                    # logs
npm run cf:containers              # instance status
npx wrangler secret list --config wrangler.jsonc
npx wrangler versions list --config wrangler.jsonc
```

The container keeps its settings in `~/.roblox-mcp` **inside** the instance, so a
redeploy or a cold start resets dashboard/decompiler/semantic settings. Export
anything you want to keep, or set it again through the dashboard.

---

## Mode 2 — Cloudflare Tunnel (free, runs on your own device)

Best when the server already runs on your PC or phone and you only need a public
HTTPS URL. Nothing in the repo changes; the tunnel forwards to port 16384.

```bash
# 1. Start the bridge
node dist/index.js --http            # or: bash termux-start.sh --cf (Android/Termux)

# 2. In another terminal, publish it
cloudflared tunnel --url http://localhost:16384
# prints: https://random-words-1234.trycloudflare.com
```

Then use `https://random-words-1234.trycloudflare.com/mcp` for AI clients and
`.../mobile-connector.luau` for Roblox. Quick-tunnel URLs change on every
restart; create a **named tunnel** with your own domain for a stable hostname:

```bash
cloudflared tunnel login
cloudflared tunnel create roblox-mcp
cloudflared tunnel route dns roblox-mcp mcp.example.com
cloudflared tunnel run --url http://localhost:16384 roblox-mcp
```

Notes:

- Keep `MCP_AUTH_TOKEN` set — a tunnel URL is public.
- WebSockets work through Cloudflare automatically; if an executor misbehaves,
  set `getgenv().DisableWebSocket = true` so it uses HTTP polling.
- Cloudflare Quick Tunnels are rate-limited and not for production traffic.

---

## Why Workers-only is not supported

Running the bridge as pure Worker code would require replacing:

- `node:http` servers and the `ws` WebSocket server used by `/poll`, `/respond`, and `/mcp-relay`,
- `node:fs` script-source cache and the `dist/routes` file-based router,
- `node:net`/`node:child_process` used by local decompiler providers,
- long-lived MCP SSE sessions and per-process state (client registry, script index).

Cloudflare Containers run the real Node process, so all of that keeps working —
including the dashboard, the decompiler, and the AI chat.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `The Docker CLI is needed to build the configured image` | Start Docker Desktop / `colima start` (or set `WRANGLER_DOCKER_BIN` for Podman) |
| Deploy fails with `image platform` mismatch | Build on amd64 or use `docker build --platform linux/amd64`; Apple Silicon uses emulation |
| `503 … container is still starting` | Cold start; wait a few seconds and retry — the Roblox loader retries automatically |
| `502 … container unavailable` | Check `npm run cf:tail` for the Node crash; usually a missing secret or an out-of-memory instance (`lite` is small) |
| `/mcp` returns 401 after deploy | `MCP_AUTH_TOKEN` is set; send `Authorization: Bearer <token>` or complete the Claude OAuth flow |
| Dashboard shows no clients | The loader runs on the **Roblox client**; make sure `BridgeURL` has no `https://` prefix and the token matches |
| Container keeps restarting | Raise `CONTAINER_INSTANCE_TYPE` or `CONTAINER_IDLE_TIMEOUT_MS`, then `npm run cf:deploy` |
| Build log: `lockfile had changes, but lockfile is frozen` | Run `npm install && bun install`, commit both lockfiles (`bun.lock`, `package-lock.json`) |
| `A request to the Cloudflare API (/accounts/…/containers/me) failed` after the image builds | Containers are not enabled for the account, or the deploying token lacks the Containers scope — see *Preflight the Containers entitlement*; verify with `npx wrangler containers list`, then deploy with your own token via *Deploy from GitHub Actions* |
| `Failed to match Worker name … expected "x"` | Rename `name` in `wrangler.jsonc` to the Worker you connected (harmless warning otherwise) |
| Build log stops at the image step (`Docker CLI is needed…`) | Push the image yourself (`wrangler containers push`) and pin the digest, see *Deploying from Git* |
| Build log: `error TS…` only in Workers Builds | The bun-resolved tree drifted from npm; re-pin versions and regenerate both lockfiles, then `npm run check` |
| Costs higher than expected | Lower the instance type, shorten `CONTAINER_IDLE_TIMEOUT_MS`, and stop traffic you do not need |

## Local dry runs

```bash
npm run cf:typecheck     # type-check the Worker against @cloudflare/workers-types
npm run cf:check         # typecheck + config/contract tests
npm run cf:dev           # wrangler dev (needs Docker); reads .dev.vars
```

`.dev.vars` (git-ignored) supplies local Worker secrets:

```ini
MCP_AUTH_TOKEN=local-dev-token
CONTAINER_INSTANCE_TYPE=lite
```

## Continuous verification

`npm run check` runs the same gates CI uses: TypeScript build, the full Node test
suite (which includes `tests/cloudflare-config.test.mjs` and
`tests/lockfile-sync.test.mjs`), and the Worker type-check. If any Cloudflare wiring drifts — port mismatch between the Worker,
the Dockerfile, and `/health`, a missing binding, or a docs link that no longer
exists — the suite fails.
