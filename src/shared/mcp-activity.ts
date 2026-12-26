/**
 * Recent `/mcp` traffic.
 *
 * Remote connectors (ChatGPT, Claude) fail on their side and all the operator sees
 * is `-32603 Internal error`. This ring buffer records what actually reached the
 * server — method, whether the client sent a session header, the HTTP status we
 * answered, and the transport error if any — so `/status` can show it instead of
 * asking the user to read Render logs.
 */

export interface McpRequestRecord {
    at: number;
    method: string;
    path: string;
    status: number | null;
    sessionSent: boolean;
    accept: string;
    userAgent: string;
    rpcMethod: string | null;
    durationMs: number;
    outcome: "ok" | "client-error" | "server-error" | "pending";
    error?: string;
}

const LIMIT = 40;
const records: McpRequestRecord[] = [];
let totalRequests = 0;
let totalErrors = 0;
let lastSessionCreatedAt: number | null = null;

export function beginMcpRequest(input: {
    method: string;
    path: string;
    sessionSent: boolean;
    accept: string;
    userAgent: string;
    rpcMethod?: string | null;
}): McpRequestRecord {
    const record: McpRequestRecord = {
        at: Date.now(),
        method: input.method,
        path: input.path,
        status: null,
        sessionSent: input.sessionSent,
        accept: input.accept,
        userAgent: input.userAgent,
        rpcMethod: input.rpcMethod ?? null,
        durationMs: 0,
        outcome: "pending",
    };
    records.push(record);
    if (records.length > LIMIT)
        records.splice(0, records.length - LIMIT);
    totalRequests += 1;
    return record;
}

export function finishMcpRequest(record: McpRequestRecord, status: number | null, error?: string): void {
    record.status = status;
    record.durationMs = Math.max(0, Date.now() - record.at);
    record.error = error;
    const effective = status ?? 0;
    record.outcome = error || effective >= 500
        ? "server-error"
        : effective >= 400
            ? "client-error"
            : "ok";
    if (record.outcome === "server-error")
        totalErrors += 1;
}

export function noteSessionCreated(): void {
    lastSessionCreatedAt = Date.now();
}

export function getMcpActivity(): {
    requests: number;
    errors: number;
    lastSessionCreatedAt: number | null;
    recent: McpRequestRecord[];
} {
    return {
        requests: totalRequests,
        errors: totalErrors,
        lastSessionCreatedAt,
        recent: records.slice(-15).reverse(),
    };
}
