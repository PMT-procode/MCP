import type { IncomingMessage, ServerResponse } from "http";
import { buildDiagnostics } from "../../../shared/diagnostics.js";

/**
 * Aggregated, machine-readable view of the bridge: server, clients, tool
 * registry and recent handler failures. Backs the /status page and doubles as a
 * support request payload ("paste /api/diagnostics").
 */
export function GET(_req: IncomingMessage, res: ServerResponse): void {
    let body: string;
    try {
        body = JSON.stringify(buildDiagnostics());
    }
    catch (error) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({
            error: "diagnostics_failed",
            message: error instanceof Error ? error.message : String(error),
        }));
        return;
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(body);
}
