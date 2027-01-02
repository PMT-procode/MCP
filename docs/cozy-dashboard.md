# Cozy Craft on Render

The root URL `/` now opens Cozy Craft, a Vietnamese, mobile-friendly operations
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
- Up to 100 recent log lines, local search and level filters.
- Downloadable diagnostics excluding client identities and raw error messages.
- Log download with best-effort masking of the current token and common secret
  patterns. Review logs before sharing; automatic masking cannot recognize every
  possible secret.
- Local notes, refresh controls and an explicit pause switch.

## Requests and Render limits

Default refresh is every 10 seconds. Each cycle fetches diagnostics once; it only
fetches logs when the log page is open. Cycles never overlap and requests time out
after 12 seconds. Background tabs stop fetching. Failures back off (up to 60
seconds), and `429`/`503` respect Retry-After (up to 24 hours). Manual refresh also
respects this cooldown. Failed requests do not replay game actions or AI calls.
No fonts, images, UI frameworks or scripts are fetched from a CDN.

Free Render instances may sleep. The first visit may wait for a cold start. The
dashboard does not keep a background heartbeat to prevent sleeping. Choose an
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
