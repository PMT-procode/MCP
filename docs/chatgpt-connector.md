# ChatGPT connector guide (custom MCP server)

Yes — **ChatGPT can connect**, but only on a paid plan and only on the **web**
(ChatGPT cannot add custom MCP servers from the iOS/Android app). OpenAI changes
this UI often; if a menu name differs, look for **Plugins** first.

| Plan | Add a custom MCP server? | Write tools (`execute`, `remote-spy`, …) |
| --- | --- | --- |
| Free | **No** | No — use the dashboard chat (`<URL>/ai`) instead |
| Go | **No** (plugin creation exists, custom MCP is not listed) | No |
| Plus | **Yes** (`Developer mode (beta)` per OpenAI's pricing page) | Reported as read/fetch only in OpenAI's help center — test in your account |
| Pro | **Yes** | Read/fetch only per OpenAI's help center |
| Business / Enterprise / Edu | **Yes**, created/published by an admin | Yes, with confirmation (beta) |

Sources disagree on Plus/Pro write access, so treat any write tool as "may be
blocked" on individual plans. Everything in this guide is the *server* side, which
is the same for every plan: public HTTPS, `/mcp`, OAuth or no-auth.

## What ChatGPT requires from the server

| Requirement | This server |
| --- | --- |
| Public HTTPS URL ending in `/mcp` | ✅ `https://<host>/mcp` (Render, Tunnel, VM) |
| Streamable HTTP or SSE transport | ✅ `/mcp` (streamable HTTP) |
| OAuth, no authentication, or mixed | ✅ built-in OAuth **and** `?token=` fallback |
| No custom `Authorization` header support | ✅ covered — ChatGPT can't send one, so use OAuth or the token URL |
| OAuth discovery + dynamic client registration + PKCE S256 | ✅ `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server`, `POST /oauth/register` |
| Refresh tokens / `offline_access` advertised | ✅ `refresh_token` grant, access token lives 1 hour, `offline_access` now advertised |
| Tool `readOnlyHint` annotations | ✅ every tool declares it — read-only tools run without a prompt, write tools ask |
| Web UI only | ⚠️ that's why the add flow must be done in a browser, not the app |

## Path A — OAuth (recommended)

1. Make sure the server answers:

   ```text
   https://<host>/health                                      → {"status":"ok","auth":"enabled"}
   https://<host>/.well-known/oauth-protected-resource/mcp    → {"resource":"https://<host>/mcp",…}
   https://<host>/.well-known/oauth-authorization-server      → has authorization_endpoint / token_endpoint / registration_endpoint
   ```

2. ChatGPT on the web → **Plugins → + (Add) → Add custom MCP server**
   (older accounts: **Settings → Security and login → Developer mode**, then
   **Create**; some builds show it as **Settings → Apps & Connectors → Advanced**).
3. Fill in:
   - **Name:** `Roblox MCP`
   - **Connection → Server URL:** `https://<host>/mcp` (nothing else, no `?token=`)
   - **Authentication:** **OAuth** (Client ID / secret: leave blank — dynamic
     registration is supported)
4. Tick **I understand and want to continue** → **Create as a plugin**.
5. A browser window opens on this server's **Connect Roblox MCP** page → enter your
   `MCP_AUTH_TOKEN` → **Authorize Roblox MCP**. It is exchanged for a 1-hour access
   token and never stored by ChatGPT.
6. Install the plugin, open a new chat, type **`@`** and pick the plugin.

## Path B — token in the URL (no OAuth)

Use this if your ChatGPT build has no OAuth option, or OAuth keeps failing on the
discovery metadata.

- Authentication: **No authentication**
- Server URL: `https://<host>/mcp?token=<MCP_AUTH_TOKEN>`

The token is then part of the URL (visible in ChatGPT's plugin settings and in
request logs). Use a long random value, and revoke by changing `MCP_AUTH_TOKEN` on
the host — which breaks every other client too, so update them as well.

## Path C — inside the dashboard (works on Free)

Free accounts cannot add custom MCP servers at all. The dashboard ships its own
chat with full tool access:

```text
https://<host>/ai
```

Point it at any Anthropic/OpenAI-compatible endpoint with your own key. No ChatGPT
plan required, and screenshots arrive as vision content.

## Read-only vs write on ChatGPT plans

ChatGPT reads the MCP `readOnlyHint` annotation: tools marked read-only run directly,
anything else is a write action and asks for confirmation (or is blocked entirely on
read/fetch-only plans).

| Read-only (safe everywhere) | Write (needs confirmation / paid workspace) |
| --- | --- |
| `list-clients`, `get-client-capabilities`, `get-connector-health`, `get-loadstring`, `get-session-alerts` | `execute`, `execute-file`, `get-data-by-code` |
| `get-game-info`, `get-player-state`, `get-descendants-tree`, `get-script-content`, `script-grep`, `search-instances`, `semantic-search-scripts`, `get-console-output`, `get-game-guis`, `get-ai-script-context` | `set-active-client`, `remote-spy`, `click-button`, `type-text-box`, `anticheat-bypass`, `decrypt-remote`, `create-diagnostic-snapshot` |
| `scan-anticheat`, `find-game-systems`, `trace-game-activity`, `client-screenshot`, `list-roblox-windows`, `screenshot-window` | |

On a read/fetch-only plan, expect "this action is not available" for the right-hand
column — that is a plan limit, not a server bug.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| No **Add custom MCP server** entry | Free/Go plan, or workspace blocks it | Upgrade, or use `<URL>/ai`; in a workspace ask an admin to enable "Create plugins with MCPs" |
| Menu missing on the phone | Custom connectors are web-only | Do it in a browser on a computer |
| "Couldn't reach server" | Server asleep (Render free cold start) or URL lacks `/mcp` | Open `/health` first, wait ~1 min, re-add |
| OAuth page shows `invalid_client` | Client registration wasn't stored (server restarted) | Restart the add flow — registration is in memory |
| Connector works, then dies after ~1 hour | No refresh token issued / not advertised | This server issues refresh tokens and advertises `offline_access`; if it still happens, reload the plugin or re-authorize |
| Tool list looks old | ChatGPT caches tool definitions | Plugin settings → **Refresh** |
| Write tools refused | Your plan is read/fetch-only | Do writes from Claude/Cursor, or from the dashboard |

## Safety

- Only add the plugin to your own deployment; anyone with the URL and token can
  drive the Roblox client connected to it.
- Do not paste `MCP_AUTH_TOKEN` into a chat message — the server only needs it in the
  OAuth authorize form (Path A) or the URL (Path B).
- Confirm before approving write actions: `execute` runs arbitrary Luau in your game
  session.
