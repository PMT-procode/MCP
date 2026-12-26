import type { IncomingMessage, ServerResponse } from "http";
/**
 * Unauthenticated liveness probe.
 *
 * Used by container platforms (Cloudflare Containers, Railway, Render, Docker
 * HEALTHCHECK, Termux) to decide when the bridge is ready to accept traffic.
 * It intentionally exposes no client, script, or token data.
 */
export declare function GET(_req: IncomingMessage, res: ServerResponse): Promise<void>;
