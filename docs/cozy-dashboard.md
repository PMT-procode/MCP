# Cozy Craft on Render

The root URL `/` now opens Cozy Craft, a text-only, Vietnamese, mobile-friendly operations
dashboard. `/classic` retains the original dashboard. `/status`, `/health` and
all existing API paths remain available.

## Deploy

Use a Render **Web Service**, with the repository's Dockerfile. The existing
`render.yaml` continues to work; no new database, dependency or build command is
needed. Set `MCP_AUTH_TOKEN` on Render, then deploy the branch containing these
changes. Use `/health` as the health check. Set `PUBLIC_BASE_URL` to your service's
HTTPS origin if using OAuth.

Open the root URL, choose **Tùy chỉnh**, enter the same MCP auth token, and click
**Lưu & kết nối**. It stays in sessionStorage for that tab session rather than in
the URL or persistent localStorage. Browser session restore may restore session
storage; use **Quên token** to explicitly remove it. Notes and refresh preferences
are local to the browser and never sent to the server.

## Included

- Server health, measured browser/server round-trip, memory, uptime and build.
- Searchable client connection status, without sending game commands.
- Choose 50, 100 or 250 recent log lines, local search and level filters; unchanged
  log batches are skipped using a cursor.
- Text navigation and controls without emoji or icon dependencies.
- Client status/mobile filters and CSV export, a browser-local task checklist,
  compact layout mode, and keyboard shortcuts (R to refresh, / to search).
- A Performance page with the last 30 measured dashboard response times, request
  counts, received response body bytes, failures and self-health monitor status.
- Downloadable diagnostics excluding client identities and raw error messages.
- Log download with best-effort masking of the current token and common secret
  patterns. Review logs before sharing; automatic masking cannot recognize every
  possible secret.
- Local notes, refresh controls and an explicit pause switch.

## Requests and Render limits

Default refresh is every 5 seconds, with 2/5/10/30-second choices. Each cycle
uses one compact `/api/workspace` request. Logs join the same response only when
the log page is open; unchanged batches are omitted. Client/log DOM is reused
when content is unchanged. Cycles never overlap and requests time out
after 12 seconds. Background tabs stop fetching. Failures back off (up to 60
seconds), and `429`/`503` respect Retry-After (up to 24 hours). Manual refresh also
respects this cooldown. Failed requests do not replay game actions or AI calls.
No fonts, images, UI frameworks or scripts are fetched from a CDN. HTML, CSS and
JavaScript are compressed once per process and use ETag revalidation (304) to
avoid downloading unchanged files. Private workspace responses are never cached
in a shared cache. Response times depend on network and hosting; no fixed speed
is guaranteed.

Free Render instances may sleep. The first visit may wait for a cold start. The
server includes an optional self-health monitor described below. Choose an
always-on instance if continuous availability matters. Render and AI provider
quotas still apply; this update cannot remove them. Dashboard round-trip is not
AI generation time or in-game tool latency.

The existing localhost-only administration settings remain localhost-only;
this update does not grant remote access to local setup actions.

## Maintenance fixes

- Local admin credentials are validated before being accepted by the server.
- UTF-8 request bodies decode after buffering, preserving split Vietnamese/emoji.
- Request bodies are bounded at 16 MiB and interrupted/invalid bodies reject.
- Unknown routes return JSON 404; unsupported methods return 405 with Allow.
- The prepare script uses fileURLToPath for Windows and paths with spaces.
- README clone commands point to this repository.

## Server self-health monitor

On Render, `RENDER_EXTERNAL_URL` enables the monitor automatically unless
`SELF_PING_ENABLED=false`. The updated Blueprint also explicitly sets
`SELF_PING_ENABLED=true` and `SELF_PING_INTERVAL_SECONDS=300`. Existing services
can use the automatic Render URL without changing the Blueprint. Outside Render,
set `SELF_PING_ENABLED=true` and `PUBLIC_BASE_URL=https://your-public-origin`.

The first ping is scheduled 20 seconds after the server starts listening. It
uses Node fetch (no curl binary required), requests only `/health` at the public
HTTPS origin, sends no auth token, rejects redirects and times out after 5 seconds.
The interval is clamped to 60–600 seconds. Requests do not overlap; failures back
off up to 15 minutes, and provider Retry-After cooldowns are respected (up to 24
hours). View status, HTTP result, latency, successes/failures and the next
scheduled time in **Hiệu suất**. Disable with `SELF_PING_ENABLED=false`.

This is a best-effort health check, not a promise to defeat Render's idle policy.
It stops when the process is suspended and cannot wake a sleeping instance.
Render may ignore self-generated traffic for idle accounting, and free instance
hours, network quotas and AI quotas still apply. No deployment was made as part
of this update; merge and deploy the new revision to activate it.
