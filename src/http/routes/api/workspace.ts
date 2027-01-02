import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { buildDiagnostics } from "../../../shared/diagnostics.js";
import { getSelfPingState } from "../../../shared/self-ping.js";
import { getServerLogs } from "../../server-logs.js";

/** Read-only operations snapshot: one small request per dashboard refresh. */
export function GET(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const diagnostics = buildDiagnostics();
    const { server, clients, errors, metrics } = diagnostics;
    const requested = Number(url.searchParams.get("limit") || "100");
    const limit = [50, 100, 250].includes(requested) ? requested : 100;
    const logs = url.searchParams.get("logs") === "1" ? getServerLogs(limit) : undefined;
    const cursor = logs ? createHash("sha256").update(JSON.stringify(logs)).digest("hex").slice(0, 24) : "";
    const unchanged = logs && url.searchParams.get("cursor") === cursor;
    const raw = Buffer.from(JSON.stringify({
        server, clients, errors: { count: errors.count },
        metrics: { calls: metrics.calls, errors: metrics.errors, inFlight: metrics.inFlight, p50Ms: metrics.p50Ms, p95Ms: metrics.p95Ms },
        selfPing: getSelfPingState(), observedAt: Date.now(),
        ...(logs ? { logs: unchanged ? undefined : logs, logCursor: cursor } : {}),
    }));
    const gzip = /(?:^|,)\s*gzip\s*(?:,|$)/.test(String(req.headers["accept-encoding"] || ""));
    const body = gzip && raw.length > 1024 ? gzipSync(raw) : raw;
    res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "Vary": "Accept-Encoding", "Content-Length": body.length,
        ...(body !== raw ? { "Content-Encoding": "gzip" } : {}),
    });
    res.end(body);
}
