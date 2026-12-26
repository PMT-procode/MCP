import os from "node:os";
import { getActiveClients, getActiveClientId } from "../bridge/handlers/shared/registry.js";
import { serverStartTime, MCP_AUTH_TOKEN, WS_PORT, HTTP_MODE, SERVER_NAME } from "../config.js";
import { getRegisteredTools } from "../tools/safe-register.js";
import { activeSessionCount as activeSessions } from "../bridge/mcp-transport.js";
import { getMetrics, type MetricsSnapshot } from "./metrics.js";
import { getBuildBranch, getBuildRevision } from "./build-info.js";
import { getMcpActivity } from "./mcp-activity.js";

/**
 * Shared diagnostics snapshot used by both `GET /api/diagnostics` and the
 * `bridge-diagnostics` MCP tool, so the dashboard, the AI, and the operator all
 * see the same numbers.
 */

export interface RouteError {
    at: number;
    method: string;
    path: string;
    message: string;
}

const recentRouteErrors: RouteError[] = [];

export function recordRouteError(method: string, path: string, message: string): void {
    recentRouteErrors.push({ at: Date.now(), method, path, message });
    if (recentRouteErrors.length > 25)
        recentRouteErrors.splice(0, recentRouteErrors.length - 25);
}

export function getRecentRouteErrors(): RouteError[] {
    return recentRouteErrors.slice(-25).reverse();
}

export interface DiagnosticsClient {
    clientId: string;
    username: string;
    placeId: number;
    placeName: string;
    jobId: string;
    executor?: string;
    platform?: string;
    mobile: boolean;
    transport: string;
    lastPollAgeMs: number | null;
    active: boolean;
}

export interface Diagnostics {
    server: {
        name: string;
        mode: "http" | "stdio";
        port: number;
        auth: "enabled" | "disabled";
        startedAt: number;
        uptimeMs: number;
        node: string;
        platform: string;
        memoryMb: number;
        pid: number;
        revision: string;
        branch: string;
    };
    clients: {
        count: number;
        activeId: string | null;
        items: DiagnosticsClient[];
    };
    tools: {
        total: number;
        readOnly: number;
        write: number;
        unannotated: string[];
    };
    errors: {
        recent: RouteError[];
        count: number;
    };
    metrics: MetricsSnapshot;
    mcp: ReturnType<typeof getMcpActivity> & { sessions: number };
    hints: string[];
}

const TOOL_STALL_MS = 45_000;

export function buildDiagnostics(): Diagnostics {
    const now = Date.now();
    const active = getActiveClients();
    const activeId = getActiveClientId() ?? null;

    const items: DiagnosticsClient[] = active.map((client) => {
        const lastPoll = (client as { lastHttpPoll?: number; lastRegistrationAt?: number }).lastHttpPoll
            ?? (client as { lastRegistrationAt?: number }).lastRegistrationAt
            ?? null;
        const age = typeof lastPoll === "number" ? Math.max(0, now - lastPoll) : null;
        return {
            clientId: client.clientId,
            username: client.username,
            placeId: client.placeId,
            placeName: client.placeName,
            jobId: client.jobId,
            executor: client.executor,
            platform: client.platform,
            mobile: Boolean(client.mobile),
            transport: client.transport,
            lastPollAgeMs: age,
            active: age === null ? true : age < TOOL_STALL_MS,
        };
    });

    const tools = getRegisteredTools();
    const readOnly = tools.filter((tool) => tool.readOnly === true).length;
    const write = tools.filter((tool) => tool.readOnly === false).length;

    const hints: string[] = [];
    if (!HTTP_MODE)
        hints.push("Server is in stdio mode: HTTP endpoints and the Roblox connector need --http.");
    if (!MCP_AUTH_TOKEN)
        hints.push("MCP_AUTH_TOKEN is unset, so /mcp and the relay are public. Set it before sharing the URL.");
    if (items.length === 0)
        hints.push("No Roblox client attached: run the loader in the executor (BridgeURL + MCP_AUTH_TOKEN) and call list-clients.");
    for (const client of items) {
        if (!client.active)
            hints.push(`Client ${client.username || client.clientId} has not polled for ${Math.round((client.lastPollAgeMs ?? 0) / 1000)}s — the executor or app was probably suspended.`);
        if (client.mobile)
            hints.push(`Client ${client.username || client.clientId} is mobile: WebSocket-era tools fall back to polling, so expect latency.`);
    }
    const metrics = getMetrics();
    if (metrics.p95Ms > 5000)
        hints.push(`Tool latency p95 is ${(metrics.p95Ms / 1000).toFixed(1)}s — mobile executors poll, so long calls are expected; run-flow batches steps into one call.`);
    if (metrics.errors > 0)
        hints.push(`${metrics.errors} tool call(s) returned an error this process (see /status → Tool activity).`);

    const EXPECTED_TOOL_COUNT = 33;
    if (tools.length < EXPECTED_TOOL_COUNT)
        hints.push(`This build registers ${tools.length} tools, but main has ${EXPECTED_TOOL_COUNT} — the deployment is behind. Redeploy (Render: Manual Deploy → Clear build cache & deploy) and refresh the connector's tool list afterwards.`);

    const mcp = getMcpActivity();
    const failedMcp = mcp.recent.filter((entry) => entry.outcome !== "ok").slice(0, 3);
    if (failedMcp.length > 0)
        hints.push(`Recent /mcp failures: ${failedMcp.map((entry) => `${entry.method} ${entry.path} → ${entry.status ?? "?"}${entry.error ? ` (${entry.error})` : ""}`).join("; ")}`);

    const recentWriteErrors = getRecentRouteErrors().filter((error) => error.path.startsWith("/api/"));
    if (recentWriteErrors.length > 0)
        hints.push(`${recentWriteErrors.length} recent /api/* handler error(s) — open /api/server-logs for the stack.`);

    return {
        server: {
            name: SERVER_NAME,
            mode: HTTP_MODE ? "http" : "stdio",
            port: WS_PORT,
            auth: MCP_AUTH_TOKEN ? "enabled" : "disabled",
            startedAt: serverStartTime,
            uptimeMs: Math.max(0, now - serverStartTime),
            node: process.versions.node,
            platform: `${os.platform()} ${os.release()} ${os.arch()}`,
            memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
            pid: process.pid,
            revision: getBuildRevision(),
            branch: getBuildBranch(),
        },
        clients: { count: items.length, activeId: activeId ?? (items[0]?.clientId ?? null), items },
        tools: { total: tools.length, readOnly, write, unannotated: tools.filter((t) => t.readOnly === null).map((t) => t.name) },
        errors: { recent: getRecentRouteErrors(), count: getRecentRouteErrors().length },
        metrics: getMetrics(),
        mcp: { ...getMcpActivity(), sessions: activeSessions() },
        hints,
    };
}

/** Compact text view for the MCP tool. */
export function formatDiagnostics(diagnostics: Diagnostics): string {
    const { server, clients, tools, errors, metrics, hints } = diagnostics;
    const lines = [
        `# Bridge diagnostics — ${server.name}`,
        `mode: ${server.mode} · port: ${server.port} · auth: ${server.auth} · node ${server.node}` +
            `\nbuild: ${server.revision} (${server.branch})`,
        `uptime: ${Math.floor(server.uptimeMs / 1000)}s · rss: ${server.memoryMb} MB · pid: ${server.pid} · ${server.platform}`,
        "",
        `## Clients (${clients.count})${clients.activeId ? ` — active: ${clients.activeId}` : ""}`,
        ...(clients.items.length === 0
            ? ["(none) Run the loader in the executor and call list-clients."]
            : clients.items.map((client) => `- ${client.username || "Unknown"} · ${client.placeName} (${client.placeId}) · ${client.transport}` +
                `${client.executor ? ` · ${client.executor}` : ""}${client.mobile ? " · mobile" : ""}` +
                ` · ${client.active ? "alive" : "STALE"}${client.lastPollAgeMs !== null ? ` (last poll ${Math.round(client.lastPollAgeMs / 1000)}s ago)` : ""}`)),
        "",
        `## Tools: ${tools.total} registered (${tools.readOnly} read-only, ${tools.write} write)` +
            (tools.unannotated.length > 0 ? ` — missing readOnlyHint: ${tools.unannotated.join(", ")}` : ""),
        "",
        `## Tool activity: ${metrics.calls} call(s), ${metrics.errors} error(s), p50 ${metrics.p50Ms}ms, p95 ${metrics.p95Ms}ms` +
            (metrics.byTool.length > 0
                ? `\n` + metrics.byTool.slice(0, 5).map((stat) => `- ${stat.tool}: ${stat.calls} call(s), avg ${stat.avgMs}ms, max ${stat.maxMs}ms${stat.errors ? `, ${stat.errors} error(s)` : ""}`).join("\n")
                : ""),
        "",
        `## MCP sessions: ${diagnostics.mcp.sessions}` +
            (diagnostics.mcp.requests > 0
                ? ` · ${diagnostics.mcp.requests} request(s), ${diagnostics.mcp.errors} failed`
                : ""),
        ...(diagnostics.mcp.recent.length === 0
            ? []
            : diagnostics.mcp.recent.slice(0, 5).map((entry) => `- ${new Date(entry.at).toISOString()} ${entry.method} ${entry.path} → ${entry.status ?? "?"} (${entry.outcome})${entry.error ? `: ${entry.error}` : ""}`)),
        "",
        `## Recent server errors: ${errors.count}`,
        ...(errors.count === 0
            ? ["(none)"]
            : errors.recent.slice(0, 5).map((error) => `- ${new Date(error.at).toISOString()} ${error.method} ${error.path}: ${error.message.slice(0, 160)}`)),
    ];
    if (hints.length > 0) {
        lines.push("", "## Hints");
        lines.push(...hints.map((hint) => `- ${hint}`));
    }
    return lines.join("\n");
}
