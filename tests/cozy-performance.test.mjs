import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { createStaticAsset } from '../dist/http/static-asset.js';
import { createSelfPingMonitor, resolveSelfPingConfig } from '../dist/shared/self-ping.js';
import { GET as workspace } from '../dist/http/routes/api/workspace.js';

const response = () => ({ status: 0, headers: {}, body: null, writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } });

test('static assets compress once, vary by encoding, and revalidate with 304', () => {
    const file = fileURLToPath(new URL('../src/http/assets/cozy/index.html', import.meta.url));
    const serve = createStaticAsset(file, 'text/html; charset=utf-8');
    const compressed = response();
    serve({ headers: { 'accept-encoding': 'gzip, br' } }, compressed);
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['Content-Encoding'], 'gzip');
    assert.equal(gunzipSync(compressed.body).toString(), readFileSync(file, 'utf8'));
    assert.ok(compressed.body.length < readFileSync(file).length / 2);
    const cached = response();
    serve({ headers: { 'accept-encoding': 'gzip', 'if-none-match': compressed.headers.ETag } }, cached);
    assert.equal(cached.status, 304);
    assert.equal(cached.body, undefined);
    const plain = response();
    serve({ headers: { 'accept-encoding': 'gzip;q=0, br' } }, plain);
    assert.equal(plain.headers['Content-Encoding'], undefined);
    assert.notEqual(plain.headers.ETag, compressed.headers.ETag);
});

test('Render self-ping uses the public origin and honors opt-out and interval bounds', () => {
    const config = resolveSelfPingConfig({ RENDER_EXTERNAL_URL: 'https://example.onrender.com/path?x=1', SELF_PING_INTERVAL_SECONDS: '1' });
    assert.equal(config.enabled, true);
    assert.equal(config.url, 'https://example.onrender.com/health');
    assert.equal(config.intervalMs, 60000);
    assert.equal(resolveSelfPingConfig({ RENDER_EXTERNAL_URL: 'https://example.onrender.com', SELF_PING_ENABLED: 'false' }).enabled, false);
    assert.equal(resolveSelfPingConfig({ SELF_PING_ENABLED: 'true' }).reason, 'public_https_url_required');
    assert.equal(resolveSelfPingConfig({ SELF_PING_ENABLED: 'true', PUBLIC_BASE_URL: 'http://example.com' }).enabled, false);
    assert.equal(resolveSelfPingConfig({ SELF_PING_INTERVAL_SECONDS: 'bad' }).intervalMs, 300000);
});

test('self health monitor records status, avoids overlap, and sends no credentials', async () => {
    let finish;
    let calls = 0;
    const config = { enabled: true, url: 'https://example.onrender.com/health', intervalMs: 300000, reason: null };
    const monitor = createSelfPingMonitor(config, async (url, options) => {
        calls++;
        assert.equal(url, config.url);
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.Authorization, undefined);
        assert.ok(options.signal instanceof AbortSignal);
        await new Promise(resolve => { finish = resolve; });
        return new Response('{}', { status: 200 });
    });
    const first = monitor.run();
    await monitor.run();
    assert.equal(calls, 1);
    finish(); await first;
    assert.equal(monitor.snapshot().successes, 1);
    assert.equal(monitor.snapshot().lastStatus, 200);
    assert.equal(monitor.snapshot().running, false);
    monitor.stop();
});

test('self health monitor respects provider cooldown rather than retrying immediately', async () => {
    let calls = 0;
    const monitor = createSelfPingMonitor({ enabled: true, url: 'https://example.onrender.com/health', intervalMs: 300000, reason: null }, async () => {
        calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '900' } });
    });
    await monitor.run(); await monitor.run();
    assert.equal(calls, 1);
    assert.equal(monitor.snapshot().failures, 1);
    assert.equal(monitor.snapshot().reason, 'request_failed');
});

test('workspace combines read-only state and optional logs, with cursor and private cache policy', () => {
    const first = response();
    workspace({ headers: {} }, first, new URL('https://example.com/api/workspace?logs=1&limit=100'));
    const data = JSON.parse(first.body.toString());
    assert.ok(data.server);
    assert.ok(data.selfPing);
    assert.ok(Array.isArray(data.logs));
    assert.equal(first.headers['Cache-Control'], 'private, no-store');
    const second = response();
    workspace({ headers: {} }, second, new URL(`https://example.com/api/workspace?logs=1&limit=100&cursor=${data.logCursor}`));
    assert.equal(JSON.parse(second.body.toString()).logs, undefined);
    const small = response();
    workspace({ headers: {} }, small, new URL('https://example.com/api/workspace'));
    assert.equal(JSON.parse(small.body.toString()).logs, undefined);
    assert.equal(JSON.parse(small.body.toString()).metrics.recent, undefined);
});

test('new dashboard renders without emoji, symbolic icon labels or external asset dependencies', () => {
    const html = readFileSync(new URL('../src/http/assets/cozy/index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /[\p{Extended_Pictographic}♧▦≋✦✧✿↻→↓]/u);
    assert.doesNotMatch(html, /<svg\b|<i\b|<img\b/i);
    assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
    assert.match(html, /id="performance"/);
    assert.match(html, />Làm mới<\/button>/);
});
