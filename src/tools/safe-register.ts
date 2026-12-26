import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toolTextResponse } from "./factory.js";

/**
 * Tools used to fail with the SDK's opaque `-32603 Internal error` whenever a
 * handler threw: a missing client, a JSON decode of an empty body, a relay that
 * went away. Clients show that as "Internal error" with no clue what happened.
 *
 * `guardToolErrors` wraps every `registerTool` callback so a throw becomes a
 * normal tool result (`isError: true`) that names the tool and the cause.
 */
export interface RegisteredToolInfo {
    name: string;
    readOnly: boolean | null;
}

const registeredTools = new Map<string, RegisteredToolInfo>();

/**
 * Names + read/write classification of every tool registered this process.
 * Keyed by name because the HTTP server and the in-process custom-AI client each
 * call `registerAllTools` — counts must stay stable at 32, not 64.
 */
export function getRegisteredTools(): RegisteredToolInfo[] {
    return [...registeredTools.values()];
}

export function guardToolErrors(server: McpServer): McpServer {
    const target = server as unknown as {
        registerTool: (name: string, config: unknown, callback: (...args: unknown[]) => unknown) => unknown;
    };
    const original = target.registerTool.bind(server);
    target.registerTool = (name: string, config: unknown, callback: (...args: unknown[]) => unknown) => {
        const annotations = (config as { annotations?: { readOnlyHint?: boolean } } | null)?.annotations;
        registeredTools.set(name, {
            name,
            readOnly: typeof annotations?.readOnlyHint === "boolean" ? annotations.readOnlyHint : null,
        });
        const guarded = async (...args: unknown[]) => {
            try {
                return await callback(...args);
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                const stackLine = error instanceof Error && error.stack
                    ? error.stack.split("\n")[1]?.trim()
                    : undefined;
                console.error(`[Tools] ${name} threw:`, error);
                return toolTextResponse([
                    `Tool \`${name}\` failed before it could answer: ${message}`,
                    stackLine ? `  at ${stackLine}` : "",
                    "",
                    "This is a server-side failure, not a Roblox response. Common causes:",
                    "  • no Roblox client is attached (call list-clients, then run the loader again)",
                    "  • the client disconnected mid-call (get-connector-health shows the last poll)",
                    "  • the argument could not be parsed (check types, e.g. numbers vs strings)",
                    "Retry once, then open /status on the server for a live diagnosis.",
                ].filter(Boolean).join("\n"), {}, true);
            }
        };
        return original(name, config, guarded);
    };
    return server;
}
