import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import { MCP_ALLOW_REMOTE_ADMIN, MCP_AUTH_TOKEN } from "../config.js";
export const LOCAL_ADMIN_HEADER = "x-roblox-mcp-admin-token";
const localAdminToken = crypto.randomBytes(32).toString("base64url");
function isLoopbackAddress(address: string | undefined): boolean {
    const normalized = address?.replace(/^\[|\]$/g, "");
    return (normalized === "127.0.0.1" ||
        normalized === "::1" ||
        normalized === "::ffff:127.0.0.1" ||
        normalized === "localhost");
}
function requestIsSameOrigin(req: IncomingMessage): boolean {
    const fetchSite = req.headers["sec-fetch-site"];
    if (typeof fetchSite === "string" && fetchSite !== "same-origin" && fetchSite !== "none") {
        return false;
    }
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (!host)
        return false;
    let hostName: string;
    try {
        hostName = new URL(`http://${host}`).hostname;
    }
    catch {
        return false;
    }
    if (!isLoopbackAddress(hostName))
        return false;
    if (!origin)
        return true;
    try {
        const parsed = new URL(origin);
        return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host === host;
    }
    catch {
        return false;
    }
}
function tokensMatch(received: string): boolean {
    const expected = Buffer.from(localAdminToken);
    const actual = Buffer.from(received);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
export function canIssueLocalAdminToken(req: IncomingMessage): boolean {
    return isLoopbackAddress(req.socket.remoteAddress) && requestIsSameOrigin(req);
}
export function getLocalAdminToken(): string {
    return localAdminToken;
}
function configuredTokenMatches(presented: string): boolean {
    if (!MCP_AUTH_TOKEN)
        return false;
    const expected = Buffer.from(MCP_AUTH_TOKEN);
    const actual = Buffer.from(presented);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
// Hosted deployments (e.g. Cloudflare Workers + Containers) proxy every
// request through the platform, so requests never arrive from loopback and
// the in-process token cannot be issued. When MCP_ALLOW_REMOTE_ADMIN is set
// (the Cloudflare container entrypoint sets it), the configured
// MCP_AUTH_TOKEN presented as a Bearer or admin header authorizes admin
// APIs instead. Requires knowing the deployment secret; without a
// configured token this always fails closed.
function isAuthorizedRemoteAdminRequest(req: IncomingMessage): boolean {
    if (!MCP_ALLOW_REMOTE_ADMIN || !MCP_AUTH_TOKEN)
        return false;
    const adminHeader = req.headers[LOCAL_ADMIN_HEADER];
    if (typeof adminHeader === "string" && adminHeader.length > 0 && configuredTokenMatches(adminHeader))
        return true;
    const authorization = req.headers.authorization;
    if (typeof authorization === "string" && authorization.startsWith("Bearer ") &&
        configuredTokenMatches(authorization.slice("Bearer ".length)))
        return true;
    return false;
}
export function isAuthorizedLocalAdminRequest(req: IncomingMessage): boolean {
    if (canIssueLocalAdminToken(req)) {
        const header = req.headers[LOCAL_ADMIN_HEADER];
        if (typeof header === "string" && tokensMatch(header))
            return true;
    }
    return isAuthorizedRemoteAdminRequest(req);
}
