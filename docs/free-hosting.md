# Free hosting options

> Everything below costs **$0** (or runs on hardware you already own). If you want
> Cloudflare's own edge to host the bridge, read the note at the end — that path
> is paid.

The bridge is one Node process that serves `/mcp`, `/poll`, `/register`,
`/mobile-connector.luau`, `/health`, and the dashboard on **one port**. Any host
that can run a container or Node 20+ can run it.

| Option | Cost | Public URL | Stays warm | Notes |
| --- | --- | --- | --- | --- |
| **Cloudflare Tunnel** (quick tunnel) | $0, no account | random `*.trycloudflare.com` | only while your device runs | Same process you already run locally, published through Cloudflare's edge |
| **Render free web service** | $0 | `https://<name>.onrender.com` | no — sleeps after ~15 min idle, ~1 min cold start | Docker deploy via `render.yaml` |
| **On your own PC / phone (Termux) + tunnel** | $0 | tunnel or LAN IP | while the device runs | `docker compose up` or `bash termux-start.sh` |
| **Oracle Cloud / any always-free VM** | $0 | your VM IP or a tunnel | yes | Run `docker compose up -d`, then `cloudflared` |
| **Hugging Face Space (Docker)** | $0 | `https://<user>-<space>.hf.space` | sleeps when unused | Public — always set `MCP_AUTH_TOKEN` |
| Cloudflare Containers | **$5/mo** Workers Paid | `https://<worker>.workers.dev` | yes, per idle timeout | [Cloudflare Hosting Guide](setup-cloudflare.md) |

> **Cloudflare Containers are not free.** The container pricing page lists no Free
> plan allotment; Docker/container deployments require the Workers Paid plan
> ($5/month per account, with 25 GiB-hours memory, 375 vCPU-minutes and
> 200 GB-hours of disk included). Workers/Pages alone are free but cannot run this
> process — see [why](setup-cloudflare.md#why-workers-only-is-not-supported).
> **Cloudflare Tunnel, however, is free.**

## 1. Cloudflare Tunnel (free, 5 minutes)

```bash
# On your PC (or Termux on Android):
node dist/index.js --http                      # or: bash termux-start.sh --cf

# In a second terminal:
cloudflared tunnel --url http://localhost:16384
```

Cloudflare prints `https://random-words-1234.trycloudflare.com`. Use it for
everything:

```lua
getgenv().BridgeURL = "random-words-1234.trycloudflare.com"
getgenv().MCP_AUTH_TOKEN = "your-token"
loadstring(game:HttpGet("https://random-words-1234.trycloudflare.com/mobile-connector.luau"))()
```

MCP clients use `https://random-words-1234.trycloudflare.com/mcp`. Quick-tunnel
URLs change on every restart — use a **named tunnel** with a domain you own for a
stable hostname (`cloudflared tunnel create` / `route dns`), or keep reading for a
host that keeps the URL.

## 2. Render free tier (free cloud URL, sleeps when idle)

1. Push your fork to GitHub, then **render.com → New → Blueprint** and pick the
   repo. `render.yaml` already describes the service (Docker, free plan,
   `/health`).
2. Set `MCP_AUTH_TOKEN` in the service's environment when prompted.
3. Open `https://<service>.onrender.com/health` — first request may take ~1 minute
   because free services sleep. Everything after that is warm until it idles out.

Free services have 512 MB RAM / 0.1 CPU, so heavy decompiler workflows are slow;
MCP tools, the relay, the dashboard, and script inspection work fine.

Vietnamese walkthrough (server URL → Roblox loader → AI client): [Cách dùng](quickstart-vi.md).

### Render: what goes in each field (there is no "Publish Directory")

`Publish Directory` belongs to **Static Site** services, which only serve files and
cannot run this bridge (it is a Node process that listens on a port, speaks
WebSocket, and needs `node dist/index.js --http`). A static site of `dist/` will
upload fine and then return 404s and dead `/mcp` endpoints.

Use a **Web Service with the Docker runtime** instead — via Blueprint (`render.yaml`)
every field is filled in for you. Manual equivalent:

| Render field | Value |
| --- | --- |
| Type | **Web Service** (not Static Site) |
| Language / Runtime | **Docker** |
| Branch | `main` |
| Root Directory | *(empty)* |
| Dockerfile Path | `./Dockerfile` |
| Docker Build Context Directory | `.` |
| Docker Command | *(empty — the image's CMD is used)* |
| **Publish Directory** | **N/A** — does not exist for Docker services |
| Health Check Path | `/health` |
| Instance Type | **Free** |
| Environment | `MCP_AUTH_TOKEN=<random>`, `PUBLIC_BASE_URL=https://<name>.onrender.com` |

Port: leave Render's detected port alone — the image reads `PORT` (default 16384).

## 3. Your own machine (free forever)

```bash
cp .dev.vars.example .env        # optional: set MCP_AUTH_TOKEN
docker compose up -d             # serves http://localhost:16384
docker compose logs -f           # watch the bridge + Roblox clients
```

`docker-compose.yml` builds this repo's `Dockerfile` (node:22, ~28 MB of runtime
dependencies), maps port 16384, waits on `/health`, and restarts unless stopped.
Pair it with a Cloudflare Tunnel or Tailscale for remote access.

On Android without Docker, use Termux: `bash termux-setup.sh && bash termux-start.sh --cf`.

**iPhone?** iSH cannot run this bridge — the emulator only supports Node.js 12-14
(newer builds die with `Illegal instruction`) — so the phone-only $0 route is
Render's free tier, or using iSH/Blink as an SSH client for a free VM. Details and
commands: [iOS Terminal Guide](setup-ios-terminal.md).

## Anything to watch on free hosts

- **Set `MCP_AUTH_TOKEN`.** Free URLs are public; the token protects `/mcp`,
  `/poll`, `/register`, `/respond`, and `/api/*`. `/health` stays public by design.
  Any value works — the server compares it byte-for-byte, case-sensitive, with no
  length rule and no hashing, so it is simply a password you invent:

  ```bash
  openssl rand -hex 16      # → 3f9c1a... (32 hex chars) — recommended
  ```

  In Lua, always quote it — `MCP_AUTH_TOKEN = 04102012` becomes the number
  `4102012` and loses the leading zero, so the server answers `401`.
  Rules that actually bite: **unset/empty = auth disabled** (public server), avoid
  leading/trailing spaces (a copy-paste into a dashboard field keeps them), and if
  the token travels as a query parameter (`?token=`, used by Claude.ai connectors)
  stick to `A-Z a-z 0-9 - _ .` — `?`, `&`, `#`, `/`, `+` need URL-encoding. The same
  string must be used everywhere: Render env var, `getgenv().MCP_AUTH_TOKEN` in the
  Roblox loader, and `Authorization: Bearer <token>` in MCP clients. Changing it
  later means updating clients; there are no refresh tokens for the static token.
- **Cold starts** break nothing: the Roblox loader retries, and MCP clients
  reconnect. Just expect the first request to be slow on sleeping hosts.
- **Settings reset on redeploy** when the filesystem is ephemeral
  (`~/.roblox-mcp` inside the container). Dashboard, decompiler, and semantic
  settings should be exported or re-entered.
- **Decompiler tools** spawn local binaries; free containers without those
  binaries fall back to the client-side decompiler, which works on mobile
  executors.
