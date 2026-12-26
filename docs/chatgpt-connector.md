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
blocked" on individual plans. On **Business/Enterprise/Edu** write tools are
documented as supported (see the workspace section below). Everything in this guide is the *server* side, which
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

## Business / Enterprise / Edu workspaces (full MCP, write tools included)

On a workspace plan the server is added **once by an admin/owner** and then published
to the workspace, instead of each member adding their own connector. This is also the
only plan family where OpenAI documents **full MCP support including write tools**
(so `execute`, `execute-file`, `remote-spy`, `click-button` all work, each asking for
confirmation unless you relax the approval level).

You need to be **Owner/Admin** of the workspace (or be granted the *Create plugins
with MCPs* permission on Enterprise/Edu). Members then only install the plugin.

### 1. Create the plugin (admin console)

1. Open **chatgpt.com** while signed into the Business workspace.
2. Admin console (your workspace avatar → **Admin console**, or
   *Workspace settings*) → **Plugins** → **+ / Add** → **Create MCP plugin**.
   On some rollouts the entry lives under **Workspace settings → Apps → Create**.
3. Fill in:
   - **Name:** `Roblox MCP`
   - **Connection → Server URL:** `https://<host>/mcp` — public HTTPS, exactly this
     path. (For a server inside your network, OpenAI's **Secure MCP Tunnel** is the
     only option; Render/Tunnel URLs need no tunnel.)
   - **Authentication:** **OAuth**. Leave client ID/secret empty — this server
     supports dynamic client registration and PKCE S256.
   - **Use dynamic tools** (checked by default): each member's connection discovers
     the tool list at connect time. Uncheck it for one shared list every member sees
     — that list then needs a manual **Refresh** whenever the server's tools change.
4. **Scan tools** → the browser opens the server's **Connect Roblox MCP** page →
   enter `MCP_AUTH_TOKEN` → **Authorize**. The scan then lists every tool it found.
5. Review the discovered tools (each shows as read-only or write based on the
   `readOnlyHint` annotations this server now declares) and **Create/Publish**.

### 2. Members install and use it

1. Member: **Settings → Plugins** → install `Roblox MCP` (workspace plugins appear
   there; "Disabled by admin" means the workspace policy blocks it).
2. In any chat: type **`@`** → pick `Roblox MCP` → ask, e.g.
   *"dùng Roblox MCP gọi `list-clients`"*.
3. First write action (`execute`) prompts for approval; the choice can be remembered
   for that conversation only.

### 3. Confirm the whole path works

| Step | Expected |
| --- | --- |
| `list-clients` | returns the clientId of the Roblox client attached to the same server |
| `get-game-info` | place name / PlaceId |
| `execute` with `print("hi")` | succeeds (write tool → one confirmation) + `get-console-output` shows `hi` |

If `list-clients` says no client, the plugin is fine but the Roblox loader is not
attached: check `BridgeURL` and `MCP_AUTH_TOKEN` in the executor
([Cách dùng](quickstart-vi.md)).

### 4. Workspace gotchas

- **Tool list is frozen at publish time** (with dynamic tools off) — after updating
  the server, reopen the plugin and **Refresh**, otherwise the model calls tools that
  no longer exist.
- **Approval level per plugin:** *Always ask* (safest), *Important actions*
  (default: reads run, consequential writes ask), *Never ask* (OpenAI itself flags
  this as elevated risk). For a Roblox bridge, writes run arbitrary Luau — keep it on
  *Always ask* or *Important actions*.
- **Lockdown / security settings** apply to custom MCP servers; if the plugin is
  greyed out, the workspace policy is the cause, not the server.
- **Everyone shares the token check**: the OAuth authorize form asks for
  `MCP_AUTH_TOKEN`. Any workspace member who knows it can authorize their own
  connection to *your* server — keep it long and rotate if leaked.
- **Region/rollout variance:** if `Create MCP plugin` is missing you are probably
  not Owner/Admin; ask the workspace owner to create it.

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
