export interface SelfPingConfig { enabled: boolean; url: string | null; intervalMs: number; reason: string | null; }
export interface SelfPingState {
    enabled: boolean; running: boolean; intervalMs: number; lastAt: number | null;
    nextAt: number | null; latencyMs: number | null; lastStatus: number | null;
    successes: number; failures: number; consecutiveFailures: number; reason: string | null;
}
export function resolveSelfPingConfig(env: NodeJS.ProcessEnv = process.env): SelfPingConfig {
    const enabled = env.SELF_PING_ENABLED === "true" || (env.SELF_PING_ENABLED !== "false" && Boolean(env.RENDER_EXTERNAL_URL));
    const parsed = Number(env.SELF_PING_INTERVAL_SECONDS || "300");
    const intervalMs = Math.max(60, Math.min(600, Number.isFinite(parsed) ? parsed : 300)) * 1000;
    if (!enabled) return { enabled: false, url: null, intervalMs, reason: "disabled" };
    try {
        const url = new URL(env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL || "");
        if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid public origin");
        return { enabled: true, url: new URL("/health", url.origin).href, intervalMs, reason: null };
    } catch {
        return { enabled: false, url: null, intervalMs, reason: "public_https_url_required" };
    }
}
export function createSelfPingMonitor(config: SelfPingConfig, request: typeof fetch = fetch) {
    const state: SelfPingState = { enabled: config.enabled && Boolean(config.url), running: false, intervalMs: config.intervalMs, lastAt: null, nextAt: null, latencyMs: null, lastStatus: null, successes: 0, failures: 0, consecutiveFailures: 0, reason: config.reason };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = false;
    let blockedUntil = 0;
    const delay = () => Math.max(Math.min(900000, config.intervalMs * 2 ** Math.min(state.consecutiveFailures, 2)), blockedUntil - Date.now());
    const schedule = (wait: number) => {
        if (!started || !state.enabled) return;
        clearTimeout(timer);
        state.nextAt = Date.now() + wait;
        timer = setTimeout(() => { void run().finally(() => schedule(delay())); }, wait);
        timer.unref();
    };
    async function run(): Promise<void> {
        if (!state.enabled || !config.url || state.running || Date.now() < blockedUntil) return;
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
            if (!response.ok) throw new Error("Health check failed");
            state.successes++;
            state.consecutiveFailures = 0;
            state.reason = null;
        } catch {
            state.failures++;
            state.consecutiveFailures++;
            state.reason = "request_failed";
        } finally {
            state.latencyMs = Math.max(0, Date.now() - start);
            state.running = false;
        }
    }
    return {
        run,
        snapshot: (): SelfPingState => ({ ...state }),
        start: () => { if (started) return; started = true; schedule(20000); },
        stop: () => { started = false; clearTimeout(timer); state.nextAt = null; },
    };
}
let monitor: ReturnType<typeof createSelfPingMonitor> | null = null;
export function startSelfPing(): void {
    monitor ??= createSelfPingMonitor(resolveSelfPingConfig());
    monitor.start();
}
export function getSelfPingState(): SelfPingState {
    if (monitor) return monitor.snapshot();
    return createSelfPingMonitor(resolveSelfPingConfig()).snapshot();
}
