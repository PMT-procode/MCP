import type { IncomingMessage, ServerResponse } from "http";
import { MCP_AUTH_TOKEN, serverStartTime } from "../../config.js";

/**
 * Unauthenticated liveness probe.
 *
 * Used by container platforms (Cloudflare Containers, Railway, Render, Docker
 * HEALTHCHECK, Termux) to decide when the bridge is ready to accept traffic.
 * It intentionally exposes no client, script, or token data.
 */
export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
    });
    res.end(JSON.stringify({
        status: "ok",
        role: "primary",
        startedAt: serverStartTime,
        uptimeMs: Date.now() - serverStartTime,
        auth: MCP_AUTH_TOKEN ? "enabled" : "disabled",
    }));
}
