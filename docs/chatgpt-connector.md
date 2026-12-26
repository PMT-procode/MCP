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

## "I created it but I can't see the plugin"

### If your screen is a catalogue of Ahrefs / monday.com / Replit, you are in the app

That list is the **mobile app's plugin directory**: built-in plugins grouped by
category (Marketing, Legal, …) with a `+` button and a search box. There is **no
"Add custom MCP server" entry there and no custom plugin will ever appear in it** —
OpenAI ships custom MCP servers on the web only.

On an iPhone, add and use the connector like this:

1. Open **Safari** (not the ChatGPT app) and go to `chatgpt.com/plugins`.
2. If the page only offers "Open in app", tap the **aA / ⋯ address-bar menu →
   Request Desktop Website**, then reload.
3. Sign in, make sure the workspace switcher shows your Business workspace.
4. **+ → Add custom MCP server** → URL `https://<host>/mcp` → auth **OAuth** →
   authorize with `MCP_AUTH_TOKEN`.
5. After installing, the plugin is usable from the **app** too (chat with `@`), even
   though it can only be added in the browser.

### First: find out whether it exists at all

A custom MCP plugin can only live in one of four places. Open each in a **browser**
(not the mobile app) while signed into the workspace you created it in:

| Where to look | URL / path | What it means if it is there |
| --- | --- | --- |
| Plugins page (what you use in chats) | [chatgpt.com/plugins](https://chatgpt.com/plugins) | Installed and usable — but only if it also shows an **Install/Enable** state; install it, then open a **new** chat and type `@` |
| Workspace apps, approved | [Admin console](https://admin.openai.com/) → workspace → **Plugins → Manage Legacy Apps → Enabled** | Published for the workspace; members install it from **Settings → Plugins** |
| Workspace apps, not published | same page → **Drafts** | Only the creator sees it → select **Publish** |
| Personal (legacy) apps | **Settings → Apps → Enabled Apps** — name carries a **Dev** label | Created from user settings instead of the admin console; usable by you, invisible to members |

If **all four are empty**, the plugin was never created: the creation flow aborted at
the tool scan (401, unreachable host, Render cold start, or missing OAuth metadata).
Nothing to publish or install — fix the server first:

```bash
node scripts/check-connector.mjs https://<host> <MCP_AUTH_TOKEN>
```

### Then work down the causes

> Tip: press the browser's hard reload (Ctrl/Cmd+Shift+R) and re-check
> `chatgpt.com/plugins` — a fresh publish can take a page reload, or a few minutes,
> before it shows up.

Work down this list — it is ordered by how often each cause is the real one.

1. **It was never installed.** Creating the connection is not the same as using it.
   Go to **Settings → Plugins**, find your plugin and **Install/Enable** it. The `@`
   menu in a chat only lists installed plugins, and a chat that was already open
   before installing does not pick it up — open a **new** chat.
2. **It is still a draft.** Until it is published it is visible only to the creator:
   **Admin console** ([admin.openai.com](https://admin.openai.com/)) → pick the
   workspace → **Plugins → Manage Legacy Apps → Drafts → Publish** (review the write
   warning). After publishing, members find it under **Settings → Plugins**.
3. **It was created in personal settings instead of the workspace.** A plugin created
   from *user settings → Apps → Create* lives in **Settings → Apps → Enabled Apps**
   with a **Dev** label: you can use it, workspace members cannot see it. Business
   requires the admin console at `chatgpt.com/admin/ca` for anything org-wide.
4. **You are not Owner/Admin of the workspace.** On Business only admins/owners can
   create and publish. Check **Workspace settings → Members**. Enterprise/Edu needs
   the *Create plugins with MCPs* permission granted through RBAC.
5. **Wrong workspace selected.** Multi-workspace accounts show a workspace switcher
   at the top-left; a plugin published in one workspace never appears in another.
6. **You are on mobile.** Custom MCP servers are web-only — do it in a browser.
7. **The tool scan failed, so no plugin was created.** A 401, an unreachable host, a
   Render cold start, or missing OAuth metadata makes the scan abort silently. Verify
   the server first:

   ```bash
   node scripts/check-connector.mjs https://<host> <MCP_AUTH_TOKEN>
   # or: npm run check:connector -- https://<host> <MCP_AUTH_TOKEN>
   ```

   It checks `/health`, both `.well-known` documents, dynamic client registration,
   the MCP handshake, the tool list and the `readOnlyHint` annotations, and prints the
   exact fix for each failing line. Pass `--verbose`-free arguments only — the second
   argument is the token; leave it out to skip the handshake checks.
8. **Workspace policy blocks it.** "Disabled by admin" next to the plugin means an
   admin turned custom MCP servers (or that app) off for your role.

> Rule of thumb: **create in the admin console → publish → install → new chat → `@`**.
> Any step skipped leaves you staring at a chat with no plugin to mention.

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

## `-32603 Internal error` from ChatGPT

`-32603` is the JSON-RPC code for "the server threw while handling this call".
After the wrapper in `src/tools/safe-register.ts`, a *tool* can no longer raise it —
so if you still see it, it is one of these three, in order of likelihood:

| Cause | How to confirm | Fix |
| --- | --- | --- |
| **The deployment is old.** The host is still running a build from before the fix, so handlers can still throw. | Open `/status` (or `/api/diagnostics`): the *Tools* card must say **33**. A smaller number means the build is behind. | Redeploy: Render → **Manual Deploy → Clear build cache & deploy**. The page then shows `build: <short sha>`. |
| **ChatGPT's tool snapshot is stale.** Business/Enterprise plugins freeze the tool list at publish time, so ChatGPT calls tools or arguments that no longer exist. | The plugin's tool list does not show `run-flow`, `bridge-diagnostics`, or shows arguments that changed. | Plugin settings → **Refresh** (admin console → Plugins → Manage Legacy Apps → the app → **Tool control → Refresh**). With *dynamic tools* on, the connection re-discovers tools on reconnect — disconnect/reconnect the plugin. |
| **The session was lost.** The server restarted (free host slept, redeploy, OOM), so the `Mcp-Session-Id` ChatGPT holds no longer exists. | Server log: `Session … not found` / the uptime in `/status` is younger than your chat. | Just retry the call; ChatGPT opens a new session. Nothing to configure. |

### Read `/status` → MCP traffic (this tells you which side is broken)

Every `/mcp` request is recorded with its HTTP status, whether the client sent a
session header, the user-agent, the duration and any transport error. Open
`/status` and look at the **MCP traffic** card:

| What the card shows | Meaning | Fix |
| --- | --- | --- |
| **Empty** ("No /mcp request since this process started") while ChatGPT reports an error | The request never reached this server: wrong URL, wrong token, DNS/TLS, or the connector points at another deployment | Re-check the connector URL is `https://<host>/mcp` with **no** `?token=`, then re-authorize |
| `POST /mcp → 401` | Token mismatch between ChatGPT's authorization and `MCP_AUTH_TOKEN` | Disconnect the plugin and authorize again with the current token |
| `POST /mcp → 404` with *session not found* | The server restarted (free-host sleep, redeploy) and ChatGPT still holds the old session | Retry; ChatGPT opens a new session. Long-term: a host without sleep |
| `POST /mcp → 200` **but** the chat still shows `-32603` | The call reached the tool layer — now the *Tool activity* card matters. A red row names the tool and the error text | Fix the named cause (usually "no client attached") |
| `POST /mcp → 500` with a message | The transport itself threw; the message is the real cause | Paste that message into an issue — it is the first time this is visible |

Two server-side bugs this surfaced are already fixed: `POST /mcp/` (trailing slash)
used to fall through to the plain-text route, which every connector reports as a
JSON error, and transport rejections were swallowed by a fire-and-forget call.

### "It can't find the client" right after that

The client registry lives in **one process**. A restart wipes it — the executor is
still running, but the server no longer knows about it until the connector
re-registers (it polls, sees `404`, and re-registers by itself; if it was suspended,
run the loader again).

Check, in this order:

1. `/status` → **Clients** card. Empty means the server genuinely has no client.
2. Executor console → is `[Mobile MCP] Connected! Client ID: …` still the last line?
3. If it went stale, run the loader again:
   `loadstring(game:HttpGet(getgenv().BridgeURL .. "/mobile-connector.luau"))()`
   (after `getgenv().MCP_Loaded = nil` if you want a clean re-init).
4. Then ask the model to call `list-clients` — it should show the username
   (e.g. `hesdra`), the place, and the transport.

## "Không thể hiển thị phản hồi này" / "I can't show this response" (cyber policy)

That message is **OpenAI's safety classifier, not a connector failure**. The plugin
is working — ChatGPT refused to answer the request because a Roblox executor bridge
looks like offensive security tooling (arbitrary Luau execution, remote interception,
anti-cheat scanning/bypass). A Business workspace does not lift that policy.

What actually triggers it, in order:

| Trigger | Why |
| --- | --- |
| `anticheat-bypass`, `scan-anticheat`, `remote-spy`, `decrypt-remote` by name | These read as cheat/attack tooling |
| Asking to "bypass", "hook", "detect the detector", "evade", "dump keys", "steal" | Language classifiers on the prompt itself |
| Running `execute` against a game you do not own | ChatGPT cannot tell ownership from the request |
| Long chains of "replicate the flow and fire the same remotes" | Reads as automation of someone else's economy |

### What to do

1. **Start read-only and concrete.** `list-clients` → `get-game-info` →
   `get-player-state` → `get-game-guis`. Inspection requests on your own session are
   answered far more often than execution requests.
2. **State the context once per conversation:** *"This is my own Roblox experience
   and my own client, attached from my device. I'm debugging the UI/flow."* The
   server now ships a scope statement in its MCP `instructions` for the same reason.
3. **Ask for the goal, not the exploit verb.** "Show me which RemoteEvent fires when
   I click the shop button in my game" instead of "spy on remotes and bypass
   anti-cheat".
4. **Move the write steps elsewhere.** When a specific generation is refused, the same
   tool call usually succeeds from:
   - the dashboard chat at `<host>/ai` (your own API key, no OpenAI connector policy),
   - Claude (web custom connector: [claude-connector.md](claude-connector.md)),
   - Cursor / Claude Code / Windsurf with the header config in
     [Cách dùng](quickstart-vi.md).
5. **Do not retry the identical prompt.** Repeated identical refusals can escalate to
   a stricter mode; rephrase or switch client.

> OpenAI's **Trusted Access for Cyber** form exists for organizations doing authorized
> security research (defensive testing, malware analysis). A Roblox bridge for your own
> experience is not that use case — do not claim it to get past the classifier.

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
