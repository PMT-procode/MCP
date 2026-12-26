/**
 * Tool-call metrics.
 *
 * Every MCP tool call is timed by the registration wrapper in
 * `src/tools/safe-register.ts`. The numbers back `/status`, `/api/diagnostics`
 * and the `bridge-diagnostics` tool, so "the AI feels slow" becomes a p50/p95
 * instead of a guess. Memory is bounded: aggregates are kept per tool and only a
 * ring buffer of recent calls is retained.
 */

export interface ToolCallRecord {
    id: number;
    tool: string;
    startedAt: number;
    durationMs: number;
    ok: boolean;
    error?: string;
}

export interface ToolStat {
    tool: string;
    calls: number;
    errors: number;
    avgMs: number;
    maxMs: number;
}

export interface MetricsSnapshot {
    calls: number;
    errors: number;
    inFlight: number;
    p50Ms: number;
    p95Ms: number;
    slowest: ToolCallRecord | null;
    byTool: ToolStat[];
    recent: ToolCallRecord[];
}

const RECENT_LIMIT = 200;
const ERROR_TEXT_LIMIT = 200;

const recent: ToolCallRecord[] = [];
const byTool = new Map<string, { calls: number; errors: number; totalMs: number; maxMs: number }>();
let callCounter = 0;
let inFlight = 0;
let totalCalls = 0;
let totalErrors = 0;

export function beginToolCall(): number {
    inFlight += 1;
    callCounter += 1;
    return callCounter;
}

export function endToolCall(tool: string, id: number, startedAt: number, ok: boolean, error?: string): void {
    inFlight = Math.max(0, inFlight - 1);
    const durationMs = Math.max(0, Date.now() - startedAt);
    totalCalls += 1;
    if (!ok)
        totalErrors += 1;

    const record: ToolCallRecord = {
        id,
        tool,
        startedAt,
        durationMs,
        ok,
        ...(error ? { error: error.slice(0, ERROR_TEXT_LIMIT) } : {}),
    };
    recent.push(record);
    if (recent.length > RECENT_LIMIT)
        recent.splice(0, recent.length - RECENT_LIMIT);

    const stat = byTool.get(tool) ?? { calls: 0, errors: 0, totalMs: 0, maxMs: 0 };
    stat.calls += 1;
    if (!ok)
        stat.errors += 1;
    stat.totalMs += durationMs;
    stat.maxMs = Math.max(stat.maxMs, durationMs);
    byTool.set(tool, stat);
}

function percentile(values: number[], fraction: number): number {
    if (values.length === 0)
        return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
    return sorted[index];
}

export function getMetrics(): MetricsSnapshot {
    const durations = recent.map((record) => record.durationMs);
    const slowest = recent.reduce<ToolCallRecord | null>(
        (worst, record) => (!worst || record.durationMs > worst.durationMs ? record : worst),
        null,
    );
    return {
        calls: totalCalls,
        errors: totalErrors,
        inFlight,
        p50Ms: percentile(durations, 0.5),
        p95Ms: percentile(durations, 0.95),
        slowest,
        byTool: [...byTool.entries()]
            .map(([tool, stat]) => ({
                tool,
                calls: stat.calls,
                errors: stat.errors,
                avgMs: Math.round(stat.totalMs / stat.calls),
                maxMs: stat.maxMs,
            }))
            .sort((a, b) => b.calls - a.calls),
        recent: recent.slice(-25).reverse(),
    };
}

export function resetMetrics(): void {
    recent.length = 0;
    byTool.clear();
    totalCalls = 0;
    totalErrors = 0;
    inFlight = 0;
}
