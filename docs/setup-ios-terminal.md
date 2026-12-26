# iPhone-only, terminal-based setups (iSH, a-Shell, Blink) — what actually works

> **Short version:** you cannot run this bridge *inside* iSH on iOS. It is not an
> iOS-version problem (iOS 17 is fine) and not an iSH-app-version problem — it is
> the emulator: iSH is a **32-bit x86** user-mode emulator, and modern Node.js
> builds crash there with `Illegal instruction`.
>
> 100% free iPhone-only setups that **do** work:
> **1)** Render free tier deployed from Safari (recommended),
> **2)** SSH from iSH/Blink into an always-free VM that runs Docker,
> **3)** run the bridge on any PC/Android device and use the iPhone only as the
> Roblox executor.

## Why iSH cannot run it

| Requirement | iSH reality |
| --- | --- |
| Node.js ≥ 18 (global `fetch`, `AbortSignal.timeout`, `crypto.randomUUID`, current MCP SDK) | iSH only runs old Node (12/14) from the Alpine v3.12 repos. Newer Node binaries use an instruction the emulator never implemented — `node --version` dies with `Illegal instruction` ([iSH #2335](https://github.com/ish-app/ish/issues/2335), still open) |
| 64-bit binaries | iSH is i386-only; a 64-bit executable is rejected outright |
| A long-running server | iOS suspends iSH when it leaves the foreground (people abuse location tracking to keep it alive), so the relay dies mid-session |
| The Roblox app reaching the server | iOS sandboxes apps: the Roblox executor's `127.0.0.1` is **not** iSH's loopback, and inbound LAN connections to iSH are unreliable |
| A tunnel for a public URL | `cloudflared` publishes no 32-bit x86 build, so the usual Cloudflare Tunnel shortcut is unavailable |

Even a supported Node would struggle: the emulator adds several times the
overhead, `npm install` of large trees is flaky, and suspension kills the process.
The bridge also refuses to start on Node < 18 and tells you exactly this
(`src/shared/runtime-guard.ts`).

## What works, 100% free, from the phone alone

### 1. Render free tier (recommended — no terminal needed)

Deploy this repository to Render's free plan; the repo ships `render.yaml`
(Docker, `/health` probe, free plan).

1. In Safari, fork this repo to your GitHub account.
2. [render.com](https://render.com) → sign in with GitHub → **New → Blueprint** →
   pick the fork → apply. No card, no server to keep running.
3. Set `MCP_AUTH_TOKEN` (`openssl rand -hex 16` — or any long random string).
4. Your URL: `https://<service>.onrender.com`. Free services sleep after ~15 idle
   minutes; the first request afterwards takes ~1 minute, then it is warm.

Roblox (iPhone executor):

```lua
getgenv().BridgeURL = "<service>.onrender.com"
getgenv().MCP_AUTH_TOKEN = "your-token"
loadstring(game:HttpGet("https://<service>.onrender.com/mobile-connector.luau"))()
```

Claude / MCP clients: `https://<service>.onrender.com/mcp`.

Full Vietnamese walkthrough of the whole flow (health check, loader, OAuth, example
prompts): [Cách dùng](quickstart-vi.md).

### 2. SSH from iSH (or Blink/a-Shell) into a free VM

iSH is a perfectly good **terminal** — just not a server host. Use it to run the
bridge on an always-free VM (Oracle Cloud Always Free, Google Cloud free tier,
any $0 VPS):

```bash
# inside iSH
apk add openssh-client
ssh ubuntu@<vm-ip>
# on the VM:
git clone <your fork> && cd MCP
MCP_AUTH_TOKEN=<token> docker compose up -d
cloudflared tunnel --url http://localhost:16384    # optional public HTTPS URL
```

`docker compose up -d` builds this repo's Dockerfile and serves port 16384; the
VM keeps it alive 24/7 for $0. Blink Shell is the nicest iOS client for this
(mosh keeps the session alive across network changes).

### 3. iPhone as executor only (bridge elsewhere)

Any of the other free hosts in the [Free Hosting Guide](free-hosting.md) — a PC on
the same Wi-Fi, Termux on an Android phone, Render, or a free VM. The iPhone only
needs the Roblox executor and the URL.

## If you still want to try iSH

It is useful for editing files, `git`, `curl`, and SSH — and it can prove the
blocker yourself in two commands:

```bash
# iSH
apk update && apk add nodejs
node --version      # → Illegal instruction
```

That failure is the emulator, not this project: no flag, npm trick, or repository
pin makes Node 18+ run there. Check the runtime guard message for the supported
hosts list.
