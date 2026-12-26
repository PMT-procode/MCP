import type { IncomingMessage, ServerResponse } from "http";

/**
 * /status — a self-contained live health page.
 *
 * Deliberately has no external asset dependencies (no fonts, no CDN) so it keeps
 * working on a phone over a flaky tunnel, and it degrades to a readable page even
 * if /api/diagnostics is unauthorized (it falls back to /health).
 */
const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Roblox MCP — Status</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #070a16;
    --panel: rgba(20, 26, 48, 0.72);
    --panel-solid: #111731;
    --line: rgba(122, 148, 255, 0.18);
    --text: #e8ecfb;
    --muted: #94a0c4;
    --accent: #7c8cff;
    --accent-2: #4ee1c1;
    --good: #3ddc97;
    --warn: #ffcc66;
    --bad: #ff6b8a;
    --mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    font-family: var(--sans);
    color: var(--text);
    background:
      radial-gradient(1100px 600px at 12% -10%, rgba(124, 140, 255, 0.22), transparent 60%),
      radial-gradient(900px 500px at 92% 0%, rgba(78, 225, 193, 0.16), transparent 55%),
      var(--bg);
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 22px 18px 64px; }
  header.hero {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 14px; padding: 20px 22px; margin-bottom: 18px;
    border: 1px solid var(--line); border-radius: 20px;
    background: linear-gradient(160deg, rgba(124, 140, 255, 0.16), rgba(20, 26, 48, 0.6));
    box-shadow: 0 20px 60px -30px rgba(0, 0, 0, 0.9);
    backdrop-filter: blur(14px);
  }
  .brand { display: flex; align-items: center; gap: 14px; }
  .logo {
    width: 44px; height: 44px; border-radius: 13px; display: grid; place-items: center;
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    color: #08101f; font-weight: 800; font-size: 20px;
  }
  h1 { margin: 0; font-size: 19px; letter-spacing: -0.01em; }
  .sub { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; font-family: var(--mono); }
  .pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .pill {
    display: inline-flex; align-items: center; gap: 7px;
    padding: 7px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
    border: 1px solid var(--line); background: rgba(9, 13, 28, 0.7);
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.good { background: var(--good); box-shadow: 0 0 12px var(--good); }
  .dot.warn { background: var(--warn); box-shadow: 0 0 12px var(--warn); }
  .dot.bad { background: var(--bad); box-shadow: 0 0 12px var(--bad); }
  .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
  .card {
    border: 1px solid var(--line); border-radius: 18px; padding: 16px 18px;
    background: var(--panel); backdrop-filter: blur(12px);
    box-shadow: 0 18px 50px -34px rgba(0, 0, 0, 0.95);
  }
  .card h2 {
    margin: 0 0 12px; font-size: 11.5px; letter-spacing: 0.13em; text-transform: uppercase; color: var(--muted);
  }
  .kv { display: grid; grid-template-columns: 1fr auto; gap: 7px 12px; font-size: 13.5px; }
  .kv dt { color: var(--muted); }
  .kv dd { margin: 0; font-family: var(--mono); font-size: 12.5px; text-align: right; }
  .client { border: 1px dashed var(--line); border-radius: 14px; padding: 12px 13px; margin-bottom: 10px; }
  .client:last-child { margin-bottom: 0; }
  .client-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .client-name { font-weight: 650; font-size: 14px; }
  .client-meta { color: var(--muted); font-size: 12px; font-family: var(--mono); margin-top: 4px; line-height: 1.5; }
  .tag { font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); font-family: var(--mono); }
  .empty { color: var(--muted); font-size: 13px; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
  button {
    font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
    padding: 9px 14px; border-radius: 11px; color: var(--text);
    border: 1px solid var(--line); background: rgba(23, 30, 56, 0.9);
    transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
  }
  button:hover { transform: translateY(-1px); border-color: rgba(124, 140, 255, 0.55); }
  button.primary { background: linear-gradient(135deg, var(--accent), #6a7bff); border-color: transparent; color: #060b18; }
  pre {
    margin: 0; padding: 12px 13px; border-radius: 13px; overflow: auto; max-height: 300px;
    background: rgba(6, 9, 20, 0.85); border: 1px solid var(--line);
    font-family: var(--mono); font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word;
  }
  .banner {
    margin-top: 16px; padding: 14px 16px; border-radius: 14px; font-size: 13px; line-height: 1.6;
    border: 1px solid rgba(255, 107, 138, 0.45); background: rgba(255, 107, 138, 0.1); color: #ffd7de;
  }
  .banner strong { color: #fff; }
  .hint { color: var(--warn); font-size: 12.5px; line-height: 1.5; margin: 6px 0 0; }
  .hint::before { content: "▲ "; }
  .load { color: var(--muted); font-size: 12px; font-family: var(--mono); }
  footer { margin-top: 22px; color: var(--muted); font-size: 12px; display: flex; flex-wrap: wrap; gap: 14px; }
  .err { color: var(--bad); font-family: var(--mono); font-size: 12px; word-break: break-word; }
  @media (max-width: 560px) {
    .wrap { padding: 14px 12px 48px; }
    header.hero { border-radius: 16px; padding: 16px; }
    .kv { font-size: 13px; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div class="brand">
        <div class="logo">RB</div>
        <div>
          <h1>Roblox MCP — bridge status</h1>
          <p class="sub" id="endpoint">loading…</p>
        </div>
      </div>
      <div class="pills" id="pills"></div>
    </header>

    <div class="toolbar">
      <button class="primary" id="refresh">Refresh</button>
      <button id="auto">Auto-refresh: on</button>
      <button id="token">Set token</button>
      <a href="/"><button type="button">Open dashboard</button></a>
      <a href="/api/diagnostics"><button type="button">Raw JSON</button></a>
    </div>

    <div class="grid">
      <section class="card">
        <h2>Server</h2>
        <dl class="kv" id="server"><dt>—</dt><dd>—</dd></dl>
      </section>
      <section class="card">
        <h2>Tools</h2>
        <dl class="kv" id="tools"><dt>—</dt><dd>—</dd></dl>
      </section>
      <section class="card" style="grid-column: 1 / -1;">
        <h2>Tool activity <span id="callCount" class="tag">0 calls</span></h2>
        <dl class="kv" id="latency"><dt>—</dt><dd>—</dd></dl>
        <div id="perTool" style="margin-top:12px"></div>
        <div id="recentCalls" style="margin-top:10px"></div>
      </section>
      <section class="card" style="grid-column: 1 / -1;">
        <h2>Clients <span id="clientCount" class="tag">0</span></h2>
        <div id="clients"><p class="empty">No client attached yet. Run the loader in the executor.</p></div>
      </section>
      <section class="card" style="grid-column: 1 / -1;">
        <h2>Recent server errors <span id="errorCount" class="tag">0</span></h2>
        <div id="errors"><p class="empty">None recorded this process.</p></div>
      </section>
      <section class="card" style="grid-column: 1 / -1;">
        <h2>MCP traffic <span id="mcpMeta" class="tag">0 requests</span></h2>
        <div id="mcpTraffic"><p class="empty">No /mcp request since this process started.</p></div>
      </section>
      <section class="card" style="grid-column: 1 / -1;">
        <h2>Loader snippet</h2>
        <pre id="loader">Set the host in the dashboard to generate one.</pre>
      </section>
    </div>

    <div id="banner"></div>
    <div id="hints"></div>

    <footer>
      <span class="load" id="stamp"></span>
      <a href="/health">/health</a>
      <a href="/api/server-logs">/api/server-logs</a>
      <a href="/mcp-info">/mcp-info</a>
      <a href="/ai">/ai chat</a>
    </footer>
  </div>

<script>
(() => {
  const tokenKey = 'roblox-mcp-status-token';
  const els = {
    pills: document.getElementById('pills'),
    server: document.getElementById('server'),
    tools: document.getElementById('tools'),
    clients: document.getElementById('clients'),
    clientCount: document.getElementById('clientCount'),
    errors: document.getElementById('errors'),
    callCount: document.getElementById('callCount'),
    latency: document.getElementById('latency'),
    perTool: document.getElementById('perTool'),
    recentCalls: document.getElementById('recentCalls'),
    mcpMeta: document.getElementById('mcpMeta'),
    mcpTraffic: document.getElementById('mcpTraffic'),
    errorCount: document.getElementById('errorCount'),
    hints: document.getElementById('hints'),
    banner: document.getElementById('banner'),
    loader: document.getElementById('loader'),
    stamp: document.getElementById('stamp'),
    endpoint: document.getElementById('endpoint'),
  };
  let auto = true;
  let token = localStorage.getItem(tokenKey) || '';
  const origin = location.origin;
  const NL = String.fromCharCode(10);
  const hostOnly = () => origin.split('//').pop();
  els.endpoint.textContent = hostOnly() + ' · node ' + 'server';
  els.loader.textContent = 'getgenv().BridgeURL = "' + origin + '"' + NL +
    'getgenv().MCP_AUTH_TOKEN = "<MCP_AUTH_TOKEN>"' + NL +
    'loadstring(game:HttpGet(getgenv().BridgeURL .. "/mobile-connector.luau"))()';

  const pill = (label, state, title) =>
    '<span class="pill" title="' + (title || '') + '"><span class="dot ' + state + '"></span>' + label + '</span>';

  const ms = (value) => {
    if (typeof value !== 'number') return '—';
    const s = Math.floor(value / 1000);
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d) return d + 'd ' + h + 'h';
    if (h) return h + 'h ' + m + 'm';
    if (m) return m + 'm ' + (s % 60) + 's';
    return s + 's';
  };
  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const row = (label, value) => '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>';

  async function fetchJson(path) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(path, { headers, cache: 'no-store' });
    if (response.status === 401) {
      const entered = window.prompt('This deployment needs MCP_AUTH_TOKEN to show diagnostics:');
      if (entered) {
        token = entered.trim();
        localStorage.setItem(tokenKey, token);
        return fetchJson(path);
      }
    }
    if (!response.ok) throw new Error(path + ' → HTTP ' + response.status);
    return response.json();
  }

  function renderHealthOnly(health, error) {
    els.pills.innerHTML = pill('server: ' + (health && health.status === 'ok' ? 'up' : 'down'), health && health.status === 'ok' ? 'good' : 'bad') +
      pill('auth: ' + ((health && health.auth) || 'unknown'), health && health.auth === 'enabled' ? 'good' : 'warn', 'MCP_AUTH_TOKEN');
    els.server.innerHTML = row('status', (health && health.status) || 'unknown') +
      row('auth', (health && health.auth) || 'unknown') +
      row('uptime', ms(health && health.uptimeMs));
    els.tools.innerHTML = row('diagnostics', 'requires auth');
    els.clients.innerHTML = '<p class="empty">Attach a client, then set the token above to see details.</p>';
    els.errors.innerHTML = '<p class="empty">' + esc(error) + '</p>';
  }

  function render(data) {
    const server = data.server || {};
    const clients = data.clients || { items: [] };
    const tools = data.tools || {};

    els.pills.innerHTML = pill('server: up', 'good') +
      pill('auth: ' + (server.auth || 'unknown'), server.auth === 'enabled' ? 'good' : 'warn', 'MCP_AUTH_TOKEN') +
      pill('clients: ' + (clients.count || 0), clients.count ? 'good' : 'warn') +
      pill('errors: ' + ((data.errors && data.errors.count) || 0), (data.errors && data.errors.count) ? 'bad' : 'good');

    els.server.innerHTML = row('mode', server.mode + ' · port ' + server.port) +
      row('node', server.node + ' · pid ' + server.pid) +
      row('uptime', ms(server.uptimeMs)) +
      row('memory', (server.memoryMb || 0) + ' MB') +
      row('platform', server.platform) +
      row('build', (server.revision || 'dev') + ' · ' + (server.branch || 'unknown'));
    els.tools.innerHTML = row('registered', tools.total) +
      row('read-only', tools.readOnly) +
      row('write', tools.write) +
      row('missing readOnlyHint', (tools.unannotated || []).length || 'none');

    els.clientCount.textContent = String(clients.count || 0);
    els.clients.innerHTML = (clients.items || []).length === 0
      ? '<p class="empty">No client attached. In the executor: set BridgeURL + MCP_AUTH_TOKEN, then load /mobile-connector.luau.</p>'
      : clients.items.map((client) => {
          const stale = client.active ? '' : ' <span class="tag" style="border-color:#ff6b8a;color:#ff6b8a">STALE</span>';
          return '<div class="client"><div class="client-head"><span class="client-name">' +
            esc(client.username || 'Unknown') + stale + '</span>' +
            '<span class="tag">' + esc(client.transport) + (client.mobile ? ' · mobile' : '') + '</span></div>' +
            '<div class="client-meta">' + esc(client.placeName) + ' · ' + esc(client.placeId) +
            (client.executor ? ' · ' + esc(client.executor) : '') +
            (client.lastPollAgeMs !== null && client.lastPollAgeMs !== undefined ? ' · last poll ' + ms(client.lastPollAgeMs) + ' ago' : '') +
            '<br>' + esc(client.clientId) + '</div></div>';
        }).join('');

    const errors = (data.errors && data.errors.recent) || [];
    els.errorCount.textContent = String((data.errors && data.errors.count) || 0);
    els.errors.innerHTML = errors.length === 0
      ? '<p class="empty">None recorded this process.</p>'
      : errors.slice(0, 6).map((error) =>
          '<pre class="err">' + esc(new Date(error.at).toLocaleTimeString() + ' · ' + error.method + ' ' + error.path + '\n' + error.message) + '</pre>'
        ).join('');

    const metrics = data.metrics || {};
    els.callCount.textContent = (metrics.calls || 0) + ' calls';
    els.latency.innerHTML = row('calls', (metrics.calls || 0) + ' · ' + (metrics.inFlight || 0) + ' in flight') +
      row('errors', metrics.errors || 0) +
      row('p50 / p95', (metrics.p50Ms || 0) + ' ms / ' + (metrics.p95Ms || 0) + ' ms') +
      row('slowest', metrics.slowest ? metrics.slowest.tool + ' · ' + metrics.slowest.durationMs + ' ms' : 'none yet');
    const perTool = (metrics.byTool || []).slice(0, 6);
    els.perTool.innerHTML = perTool.length === 0
      ? '<p class="empty">No tool calls yet this process.</p>'
      : perTool.map((stat) => {
          const slow = stat.avgMs > 2000;
          return '<div class="client"><div class="client-head"><span class="client-name">' + esc(stat.tool) + '</span>' +
            '<span class="tag" style="' + (stat.errors ? 'border-color:#ff6b8a;color:#ff6b8a' : (slow ? 'border-color:#ffcc66;color:#ffcc66' : '')) + '">' +
            stat.calls + ' calls · avg ' + stat.avgMs + ' ms</span></div>' +
            '<div class="client-meta">max ' + stat.maxMs + ' ms' + (stat.errors ? ' · ' + stat.errors + ' error(s)' : '') + '</div></div>';
        }).join('');
    const calls = metrics.recent || [];
    els.recentCalls.innerHTML = calls.length === 0
      ? ''
      : '<div class="client-meta">recent: ' + calls.slice(0, 6).map((call) =>
          '<span class="tag" style="' + (call.ok ? '' : 'border-color:#ff6b8a;color:#ff6b8a') + ';margin-right:6px">' +
          esc(call.tool) + ' ' + call.durationMs + 'ms' + (call.ok ? '' : ' ✕') + '</span>').join('') + '</div>';

    const mcp = data.mcp || { recent: [], requests: 0 };
    els.mcpMeta.textContent = (mcp.sessions || 0) + ' session(s) · ' + (mcp.requests || 0) + ' request(s)';
    els.mcpTraffic.innerHTML = (mcp.recent || []).length === 0
      ? '<p class="empty">No /mcp request since this process started. If ChatGPT reports an error, it never reached this server — check the connector URL and the token.</p>'
      : mcp.recent.map((entry) => {
          const bad = entry.outcome !== 'ok';
          const color = bad ? (entry.outcome === 'server-error' ? '#ff6b8a' : '#ffcc66') : '#3ddc97';
          return '<div class="client"><div class="client-head"><span class="client-name">' +
            esc(entry.method + ' ' + entry.path) + '</span>' +
            '<span class="tag" style="border-color:' + color + ';color:' + color + '">' + esc(String(entry.status || '—')) + ' · ' + entry.durationMs + ' ms</span></div>' +
            '<div class="client-meta">' + new Date(entry.at).toLocaleTimeString() +
            (entry.sessionSent ? ' · session header sent' : ' · no session header') +
            (entry.error ? ' · ' + esc(entry.error) : '') +
            (entry.userAgent ? '<br>' + esc(entry.userAgent) : '') + '</div></div>';
        }).join('');

    const staleBuild = (data.tools && data.tools.total) < 33;
    els.banner.innerHTML = (clients.count || 0) === 0
      ? '<div class="banner"><strong>No Roblox client attached.</strong> The client list lives in this process: after a redeploy, a crash, or a free-host sleep, every executor has to load the connector again. Then this page turns green within 5 seconds.' +
        (staleBuild ? ' <strong>Also: this build registers ' + (data.tools.total || 0) + ' tools — it is behind main (33). Redeploy first.</strong>' : '') + '</div>'
      : '';

    els.hints.innerHTML = (data.hints || []).map((hint) => '<p class="hint">' + esc(hint) + '</p>').join('');
    els.stamp.textContent = 'updated ' + new Date().toLocaleTimeString();
  }

  async function refresh() {
    try {
      const health = await fetch('/health', { cache: 'no-store' }).then((r) => r.json());
      try {
        render(await fetchJson('/api/diagnostics'));
        els.endpoint.textContent = hostOnly() + ' · node ' + health.startedAt;
      }
      catch (error) {
        renderHealthOnly(health, error.message);
      }
    }
    catch (error) {
      els.pills.innerHTML = pill('server: unreachable', 'bad');
      els.errors.innerHTML = '<pre class="err">' + esc(error.message) + '</pre>';
    }
  }

  document.getElementById('refresh').addEventListener('click', refresh);
  const autoBtn = document.getElementById('auto');
  autoBtn.addEventListener('click', () => {
    auto = !auto;
    autoBtn.textContent = 'Auto-refresh: ' + (auto ? 'on' : 'off');
  });
  document.getElementById('token').addEventListener('click', () => {
    const entered = window.prompt('MCP_AUTH_TOKEN (stored in this browser only):', token);
    if (entered !== null) {
      token = entered.trim();
      token ? localStorage.setItem(tokenKey, token) : localStorage.removeItem(tokenKey);
      refresh();
    }
  });

  refresh();
  setInterval(() => { if (auto) refresh(); }, 5000);
})();
</script>
</body>
</html>`;

export function GET(_req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    });
    res.end(PAGE);
}
