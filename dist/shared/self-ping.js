export function resolveSelfPingConfig(env = process.env) {
    const enabled = env.SELF_PING_ENABLED === "true" || (env.SELF_PING_ENABLED !== "false" && Boolean(env.RENDER_EXTERNAL_URL));
    const parsed = Number(env.SELF_PING_INTERVAL_SECONDS || "300");
    const intervalMs = Math.max(60, Math.min(600, Number.isFinite(parsed) ? parsed : 300)) * 1000;
    if (!enabled)
        return { enabled: false, url: null, intervalMs, reason: "disabled" };
    try {
        const url = new URL(env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL || "");
        if (url.protocol !== "https:" || url.username || url.password)
            throw new Error("Invalid public origin");
        return { enabled: true, url: new URL("/health", url.origin).href, intervalMs, reason: null };
    }
    catch {
        return { enabled: false, url: null, intervalMs, reason: "public_https_url_required" };
    }
}
export function createSelfPingMonitor(config, request = fetch) {
    const state = { enabled: config.enabled && Boolean(config.url), running: false, intervalMs: config.intervalMs, lastAt: null, nextAt: null, latencyMs: null, lastStatus: null, successes: 0, failures: 0, consecutiveFailures: 0, reason: config.reason };
    let timer;
    let started = false;
    let blockedUntil = 0;
    const delay = () => Math.max(Math.min(900000, config.intervalMs * 2 ** Math.min(state.consecutiveFailures, 2)), blockedUntil - Date.now());
    const schedule = (wait) => {
        if (!started || !state.enabled)
            return;
        clearTimeout(timer);
        state.nextAt = Date.now() + wait;
        timer = setTimeout(() => { void run().finally(() => schedule(delay())); }, wait);
        timer.unref();
    };
    async function run() {
        if (!state.enabled || !config.url || state.running || Date.now() < blockedUntil)
            return;
        state.running = true;
        const start = Date.now();
        state.lastAt = start;
        state.lastStatus = null;
        try {
            const response = await request(config.url, { method: "GET", signal: AbortSignal.timeout(5000), redirect: "error", headers: { "User-Agent": "CozyCraft-HealthMonitor/1.0" } });
            state.lastStatus = response.status;
            if (response.status === 429 || response.status === 503) {
                const raw = response.headers.get("retry-after");
                const seconds = raw === null ? Number.NaN : Number(raw);
                const wait = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : raw ? Date.parse(raw) - Date.now() : config.intervalMs;
                blockedUntil = Date.now() + Math.max(config.intervalMs, Math.min(86400000, Number.isFinite(wait) ? wait : config.intervalMs));
            }
            await response.body?.cancel();
            if (!response.ok)
                throw new Error("Health check failed");
            state.successes++;
            state.consecutiveFailures = 0;
            state.reason = null;
        }
        catch {
            state.failures++;
            state.consecutiveFailures++;
            state.reason = "request_failed";
        }
        finally {
            state.latencyMs = Math.max(0, Date.now() - start);
            state.running = false;
        }
    }
    return {
        run,
        snapshot: () => ({ ...state }),
        start: () => { if (started)
            return; started = true; schedule(20000); },
        stop: () => { started = false; clearTimeout(timer); state.nextAt = null; },
    };
}
let monitor = null;
export function startSelfPing() {
    monitor ??= createSelfPingMonitor(resolveSelfPingConfig());
    monitor.start();
}
export function getSelfPingState() {
    if (monitor)
        return monitor.snapshot();
    return createSelfPingMonitor(resolveSelfPingConfig()).snapshot();
}
