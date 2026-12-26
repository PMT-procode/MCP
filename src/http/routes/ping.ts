import type { IncomingMessage, ServerResponse } from "node:http";

// Lightweight liveness probe (used by container platforms such as
// Cloudflare Containers to verify the HTTP port is accepting requests).
export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ ok: true, service: "roblox-mcp" }));
}
