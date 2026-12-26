import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildDiagnostics, formatDiagnostics } from "../../../shared/diagnostics.js";
import { toolTextResponse } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool("bridge-diagnostics", {
        title: "Bridge diagnostics",
        annotations: { readOnlyHint: true },
        description: "Report the state of the bridge itself: mode, port, auth, uptime, memory, registered tool counts, every attached Roblox client with its last poll age, and recent server-side handler errors. Use this first when a tool call fails or when the user asks why something is not working — it separates 'server problem' from 'no client attached' from 'client went stale'.",
    }, async () => toolTextResponse(formatDiagnostics(buildDiagnostics())));
}
