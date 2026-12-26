# Hosting on Cloudflare (Workers + Containers)

This project can be deployed **natively on Cloudflare**. The public edge is a
Cloudflare Worker; the long-lived Node.js server itself runs in a
[Cloudflare Container](https://developers.cloudflare.com/containers/).

## Architecture

```
Internet ──HTTPS/WSS──▶ Worker (cloudflare/index.ts)
                              │  env.MCP_CONTAINER.getByName("main")
                              ▼
                        Durable Object: McpContainer (@cloudflare/containers)
                              │  fetch() proxies HTTP + WebSocket upgrades
                              ▼
                        Container (Dockerfile: node dist/index.js --http)
                              │  port 16384
                              ▼
                        Dashboard ─ MCP Streamable HTTP (/mcp)
                                  ─ WebSocket Roblox bridge ─ HTTP polling
```

Why a Container instead of a pure Worker? The server is a long-lived Node.js
process: it holds an in-memory Roblox client registry, MCP sessions, a
WebSocket server, persistent settings files and child processes. None of that
fits the Workers isolate model, but it maps 1:1 onto a Container. The Worker
is a thin, stateless proxy in front of it.

Key properties of this setup:

- **Single instance, by design.** `_ws` sessions, the client registry and MCP
  sessions live in process memory, so all traffic is routed to one named
  container instance (`getByName("main")`, `max_instances: 1`). Never
  load-balance this app across replicas.
- **WebSockets work end-to-end.** `@cloudflare/containers` proxies the
  upgrade and forwards messages both ways (each message also renews the
  container's activity timer).
- **Sleep when idle.** After 1 hour without requests or WebSocket messages
  the container sleeps (`sleepAfter = "1h"`); the next request wakes it
  (cold start takes a few seconds). A long-idle Roblox client may need its
  loader re-run after a wake-up.
- **Ephemeral disk.** Settings (dashboard theme, decompiler/semantic config)
  live in `/app/data` inside the container and reset when the instance is
  replaced. Secrets and sessions are likewise not persisted across restarts.

## Prerequisites

- A Cloudflare account with Workers enabled
- [Docker](https://docs.docker.com/get-started/get-docker/) running locally —
  `wrangler deploy` builds the container image with Docker on your machine
- Node.js 20+ and this repository installed (`npm install`)

## Deploy

```bash
npm install
npx wrangler login

# 1. Set the deployment secret BEFORE the first deploy, so the first
#    container start picks it up:
npx wrangler secret put MCP_AUTH_TOKEN
#    (use a long random value; it protects /mcp and the dashboard admin APIs)

# 2. Build the image and deploy the Worker + Container:
npm run deploy:cloudflare
```

The first deploy provisions the Container application and can take several
minutes. When it finishes, Wrangler prints your URL, e.g.
`https://roblox-mcp.<your-subdomain>.workers.dev`.

Then (recommended) tell the deployment its public URL so generated connector
loadstrings point at Cloudflare instead of `localhost`:

```bash
npx wrangler secret put PUBLIC_BASE_URL
# value: https://roblox-mcp.<your-subdomain>.workers.dev
npm run deploy:cloudflare   # redeploy so the container picks up the new env
```

## Endpoints

| Purpose | URL |
| --- | --- |
| Dashboard | `https://<host>/` |
| MCP client endpoint | `https://<host>/mcp` (Streamable HTTP, `Authorization: Bearer <MCP_AUTH_TOKEN>`) |
| Mobile connector script | `https://<host>/mobile-connector.luau` |
| Desktop connector script | `https://<host>/script.luau` |
| Health check | `https://<host>/ping` |

## Connecting things

### Dashboard

Open `https://<host>/`. The dashboard prompts for `MCP_AUTH_TOKEN` once and
stores it in your browser's local storage. Behind Cloudflare there is no
loopback request, so admin APIs (settings, server logs, client setup) are
authorized with that token instead of the local-only in-process token —
this is enabled by `MCP_ALLOW_REMOTE_ADMIN=true`, which the Worker entrypoint
sets for the container. Without `MCP_AUTH_TOKEN` configured, remote admin
stays disabled (fail-closed).

### MCP clients

Point any Streamable HTTP MCP client at `https://<host>/mcp` with the bearer
header, e.g. Claude's custom connector or a local harness config:

```json
{
  "url": "https://<host>/mcp",
  "headers": { "Authorization": "Bearer <MCP_AUTH_TOKEN>" }
}
```

### Roblox (desktop executor)

```lua
getgenv().BridgeURL = "<host>"   -- just the host: NO port, NO scheme
loadstring(game:HttpGet("https://<host>/script.luau"))()
```

The connector detects non-LAN hosts and automatically uses `wss://` /
`https://`. Do **not** append `:16384` — that port exists only inside the
container; Cloudflare terminates TLS/WSS on 443. The dashboard's
*Add Client → Direct bridge* flow produces exactly this snippet when you
paste the full `https://<host>` URL, and the `get-loadstring` MCP tool does
the same when `PUBLIC_BASE_URL` is set.

### Roblox (mobile / Delta)

```lua
getgenv().BridgeURL = "https://<host>"
getgenv().MCP_AUTH_TOKEN = "<MCP_AUTH_TOKEN>"
loadstring(game:HttpGet("https://<host>/mobile-connector.luau"))()
```

(With `PUBLIC_BASE_URL` set, the dashboard shows this snippet ready to copy.)

## Custom domain

Attach a domain to the Worker in the Cloudflare dashboard
(Workers & Pages → `roblox-mcp` → Settings → Domains & Routes → Add custom
domain), then update the `PUBLIC_BASE_URL` secret to the custom domain and
redeploy. Nothing else changes — the Worker proxies every path.

## Local development

```bash
cp .dev.vars.example .dev.vars   # fill in MCP_AUTH_TOKEN
npm run dev:cloudflare           # wrangler dev (Docker must be running)
```

For plain local server development without Cloudflare, use
`npm run build && npm run start:http` as before.

## Operations

- **Logs:** `npx wrangler tail` (observability is enabled in
  `wrangler.jsonc`).
- **Updates:** `git pull && npm install && npm run deploy:cloudflare`.
  Deploys are not transactional; during a rollout new Worker code may briefly
  talk to the previous container — restart-sensitive state (sessions,
  connected clients) may reset on rollout. Re-run the Roblox loader after
  deploying.
- **Scheduling policy:** this deployment intentionally uses the Container
  `default` scheduling policy with `max_instances: 1`, which is the mode the
  `@cloudflare/containers` helper manages (HTTP/WebSocket proxying, health
  polling, sleep timers). Wrangler may warn that default scheduling is
  "legacy"; it remains supported for this mode. Do not switch the app to the
  `durable_object` scheduling policy until the helper's start API can pass a
  container image — that also requires creating a replacement Container app.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `503` "no Container instance available" | First-ever deploy still provisioning, or a rollout is replacing the instance. Wait a few minutes and retry. |
| Dashboard loads but settings changes return `403` | `MCP_AUTH_TOKEN` secret not set on the Worker (admin APIs fail closed remotely), or the token typed in the dashboard doesn't match. Re-set the secret and redeploy. |
| `401` from `/mcp` or the Roblox client | Token mismatch. The client, MCP config and `wrangler secret put MCP_AUTH_TOKEN` must all use the same value. |
| Roblox client connects to `localhost:16384` | `PUBLIC_BASE_URL` is not set (or the container hasn't restarted since it was set). Set it and redeploy. |
| Executor times out connecting | `BridgeURL` includes `:16384` or a scheme/port combo Cloudflare doesn't serve. Use bare `<host>` (desktop) or `https://<host>` (mobile). A working check: `https://<host>/ping` returns `{"ok":true,...}` in a browser. |
| Client disconnected after being idle for a long time | The container slept after 1h of inactivity and the wake-up dropped the old session. Re-run the loader script; consider keeping traffic flowing (any MCP tool call counts as activity). |
