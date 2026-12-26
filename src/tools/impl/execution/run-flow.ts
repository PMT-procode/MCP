import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";
import { maxOutputCharsSchema, threadContextSchema } from "../../schemas.js";

const MAX_STEPS = 10;

/**
 * One MCP call, several sequential Luau steps. Mobile executors answer over
 * polling, so a five-step exploration used to cost five round trips (~2s each).
 * `run-flow` sends the steps one after another inside a single call and returns
 * a compact per-step report, stopping at the first failure unless `continueOnError`
 * is set.
 */
export default function register(server: McpServer): void {
    server.registerTool("run-flow", {
        title: "Run a sequence of code steps",
        annotations: { readOnlyHint: false },
        description: "Execute up to 10 small Luau snippets sequentially in the active Roblox client and return one combined report (per-step label, duration, output or error). Use it instead of several execute/get-data-by-code calls when the steps depend on each other and you want to save round trips on mobile. Each step must return small values; the flow stops at the first failing step unless continueOnError is true.",
        inputSchema: z.object({
            steps: z
                .array(z.object({
                    label: z.string().describe("Short name shown in the report, e.g. 'read WalkSpeed'.").optional(),
                    code: z.string().describe("Luau that MUST return one or more values (raw values, no JSONEncode)."),
                    waitMs: z.number().describe("Delay before running this step (0-5000). Useful after a UI click.").optional().default(0),
                    threadContext: threadContextSchema.optional(),
                }))
                .min(1)
                .max(MAX_STEPS)
                .describe(`Sequential steps (max ${MAX_STEPS}).`),
            continueOnError: z.boolean().describe("Keep going after a failing step (default false).").optional().default(false),
            timeoutPerStep: z.number().describe("Per-step timeout in ms (default 15000, max 120000).").optional().default(15000),
            maxOutputChars: maxOutputCharsSchema,
        }),
    }, async ({ steps, continueOnError, timeoutPerStep, maxOutputChars }) => {
        const perStepTimeout = Math.min(Math.max(timeoutPerStep, 1000), 120000);
        const lines: string[] = [`# Flow: ${steps.length} step(s)`];
        let failures = 0;
        const startedAt = Date.now();

        for (let index = 0; index < steps.length; index += 1) {
            const step = steps[index];
            const label = step.label?.trim() || `step ${index + 1}`;
            const waitMs = Math.min(Math.max(step.waitMs ?? 0, 0), 5000);
            if (waitMs > 0)
                await new Promise((resolve) => setTimeout(resolve, waitMs));

            const thread = step.threadContext ?? 8;
            const stepStarted = Date.now();
            const response = await sendAndWait({
                type: "get-data-by-code",
                data: { source: `setthreadidentity(${thread});${step.code}` },
                timeoutMs: perStepTimeout,
                maxOutputChars,
                stampClient: false,
                truncationHint: "Reduce what this step returns or lower maxOutputChars.",
            });
            const duration = Date.now() - stepStarted;
            const failed = Boolean((response as { isError?: boolean }).isError);
            if (failed)
                failures += 1;

            const body = response.content.map((part) => part.text).join("\n").trim();
            lines.push("", `## ${index + 1}. ${label} — ${failed ? "FAILED" : "ok"} (${duration}ms)`, body || "(no output)");

            if (failed && !continueOnError) {
                lines.push("", `Stopped after step ${index + 1} (set continueOnError: true to keep going).`);
                break;
            }
        }

        lines.push("", `Flow finished in ${Date.now() - startedAt}ms — ${steps.length - failures}/${steps.length} step(s) ok.`);
        return {
            content: [{ type: "text" as const, text: lines.join("\n") }],
            ...(failures > 0 && failures === steps.length ? { isError: true } : {}),
        };
    });
}
