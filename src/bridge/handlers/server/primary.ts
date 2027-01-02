import { createServer, IncomingMessage, ServerResponse } from "http";
import { WebSocket, WebSocketServer } from "ws";
import { WS_PORT, MCP_AUTH_TOKEN, HTTP_MODE } from "../../../config.js";
import { startSelfPing } from "../../../shared/self-ping.js";
import { isAuthorizedLocalAdminRequest } from "../../../http/local-admin.js";
import { dispatchHttp, dispatchWs, loadRoutes } from "../../../http/router.js";
import { activeSessionCount, createSession, getSession, deleteSession } from "../../mcp-transport.js";
import { beginMcpRequest, finishMcpRequest, noteSessionCreated } from "../../../shared/mcp-activity.js";
import { isValidMcpAccessToken, staticTokenMatches, writeMcpUnauthorized } from "../../../oauth/mcp-oauth.js";
import { resetPrimaryState, setInstanceRole, } from "../shared/communication.js";
import { resetRegistry } from "../shared/registry.js";
const PROTECTED_ROUTES = new Set([
    "/mcp",
    "/register",
    "/poll",
    "/respond",
    "/decompile",
    "/decompile-plan",
    "/decompiler-observations",
    "/mcp-relay",
    "/script-source-cache",
    "/script-sources",
]);
function hasLegacyAuth(req: IncomingMessage): boolean {
    if (!MCP_AUTH_TOKEN)
        return true;
    const authorization = req.headers["authorization"];
    if (typeof authorization === "string" && authorization.startsWith("Bearer ") && staticTokenMatches(authorization.slice("Bearer ".length)))
        return true;
    if (isAuthorizedLocalAdminRequest(req))
        return true;
    const url = new URL(req.url || "", "http://localhost");
    const queryToken = url.searchParams.get("token");
    return typeof queryToken === "string" && staticTokenMatches(queryToken);
}

function checkAuth(req: IncomingMessage, res: ServerResponse): boolean {
    if (!MCP_AUTH_TOKEN)
        return true;
    const pathname = req.url?.split("?")[0] || "";
    if (pathname === "/api/admin-session")
        return true;
    if (!PROTECTED_ROUTES.has(pathname) && !pathname.startsWith("/api/"))
        return true;
    if (hasLegacyAuth(req))
        return true;
    res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return false;
}

function checkMcpAuth(req: IncomingMessage, res: ServerResponse): boolean {
    if (!MCP_AUTH_TOKEN || hasLegacyAuth(req) || isValidMcpAccessToken(req, req.headers["authorization"]))
        return true;
    writeMcpUnauthorized(req, res);
    return false;
}
export async function startAsPrimary(): Promise<void> {
    await loadRoutes();
    return new Promise((resolve, reject) => {
        setInstanceRole("primary");
        resetRegistry();
        resetPrimaryState();
        const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
            res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, Mcp-Session-Id");
            if (req.method === "OPTIONS") {
                res.writeHead(204);
                res.end();
                return;
            }
            const rawPath = (req.url ?? "").split("?")[0];
            // Some clients POST to "/mcp/" — treat it as "/mcp" instead of falling
            // through to the plain-text route, which makes them report a JSON error.
            const pathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
            if (HTTP_MODE && pathname === "/mcp") {
                if (!checkMcpAuth(req, res))
                    return;
                const activity = beginMcpRequest({
                    method: req.method ?? "?",
                    path: rawPath,
                    sessionSent: Boolean(req.headers["mcp-session-id"]),
                    accept: String(req.headers.accept ?? ""),
                    userAgent: String(req.headers["user-agent"] ?? ""),
                    rpcMethod: req.headers["x-mcp-method"] ? String(req.headers["x-mcp-method"]) : null,
                });
                res.once("finish", () => {
                    if (activity.status === null)
                        finishMcpRequest(activity, res.statusCode);
                });
                const sessionId = req.headers["mcp-session-id"] as string | undefined;
                if (req.method === "DELETE") {
                    if (sessionId && deleteSession(sessionId)) {
                        res.writeHead(200);
                        res.end();
                    }
                    else {
                        res.writeHead(404, { "Content-Type": "application/json" });
                        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found. The Mcp-Session-Id is a temporary runtime header â do not hardcode it in your config. Remove the header and send a new initialize request." }, id: null }));
                    }
                    return;
                }
                if (sessionId) {
                    const session = getSession(sessionId);
                    if (session) {
                        session.transport.handleRequest(req, res).catch((error: unknown) => {
                            const message = error instanceof Error ? error.message : String(error);
                            console.error(`[MCP] transport error for ${req.method} ${rawPath}:`, error);
                            finishMcpRequest(activity, 500, message);
                            if (!res.headersSent) {
                                res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
                                res.end(JSON.stringify({
                                    jsonrpc: "2.0",
                                    id: null,
                                    error: {
                                        code: -32603,
                                        message: `Server failed while handling this MCP request: ${message}`,
                                        data: {
                                            path: rawPath,
                                            hint: "Check /api/server-logs. If this repeats on every call, the deployment is probably mid-restart (free host sleep) — retry, or redeploy with a clear build cache.",
                                        },
                                    },
                                }));
                            }
                        });
                    }
                    else {
                        // A stale session is the client's problem, not a server crash:
                        // keep it out of the server-error counter.
                        finishMcpRequest(activity, 404);
                        res.writeHead(404, { "Content-Type": "application/json" });
                        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found. The Mcp-Session-Id is a temporary runtime header returned by the server after initialize â do not hardcode it in your config. Remove the Mcp-Session-Id header and send a new initialize request to get a fresh session." }, id: null }));
                    }
                    return;
                }
                const session = createSession();
                noteSessionCreated();
                session.transport.handleRequest(req, res).catch((error: unknown) => {
                    const message = error instanceof Error ? error.message : String(error);
                    console.error(`[MCP] transport error on new session for ${req.method} ${rawPath}:`, error);
                    finishMcpRequest(activity, 500, message);
                    if (!res.headersSent) {
                        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
                        res.end(JSON.stringify({
                            jsonrpc: "2.0",
                            id: null,
                            error: {
                                code: -32603,
                                message: `Server failed while opening an MCP session: ${message}`,
                                data: { path: rawPath, sessions: activeSessionCount() },
                            },
                        }));
                    }
                });
                return;
            }
            if (MCP_AUTH_TOKEN && !checkAuth(req, res))
                return;
            void dispatchHttp(req, res);
        });
        httpServer.on("error", (err: NodeJS.ErrnoException) => {
            if (err.code === "EADDRINUSE") {
                reject(err);
            }
            else {
                console.error("[Primary] HTTP server error:", err);
                reject(err);
            }
        });
        httpServer.listen(WS_PORT, () => {
            console.error(`[Primary] MCP Bridge listening on port ${WS_PORT} (WebSocket + HTTP)`);
            const wss = new WebSocketServer({ server: httpServer });
            wss.on("connection", (ws, req) => dispatchWs(ws, req));
            const pingInterval = setInterval(() => {
                for (const client of wss.clients) {
                    if (client.readyState === WebSocket.OPEN) {
                        try {
                            client.ping();
                        }
                        catch {
                        }
                    }
                }
            }, 30000);
            pingInterval.unref();
            wss.on("close", () => clearInterval(pingInterval));
            startSelfPing();
            resolve();
        });
    });
}
