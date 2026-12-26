/**
 * Cloudflare hosting entry point.
 *
 * Cloudflare Workers cannot run this bridge directly: the server needs
 * `node:http`, `node:fs`, `node:net`, and long-lived WebSocket servers, which
 * are not available in the Workers runtime. Cloudflare's supported way to run a
 * Node service unchanged is **Cloudflare Containers**, so this Worker is a thin
 * front door that boots the repository `Dockerfile` inside a Container and
 * forwards every request to it.
 *
 * Why a single Durable Object: the bridge is stateful. Roblox clients register
 * with one process, MCP sessions live in memory, and a second instance would
 * split that state. All traffic is therefore pinned to one named container.
 *
 * Deploy with `npm run cf:deploy` (see docs/setup-cloudflare.md).
 */
import { DurableObject } from "cloudflare:workers";

/** Port the bridge listens on inside the container (`PORT` in the Dockerfile). */
export const CONTAINER_PORT = 16384;

/** Durable Object name that owns the single bridge container. */
export const BRIDGE_OBJECT_NAME = "roblox-mcp-bridge";

const DEFAULT_IDLE_TIMEOUT_MS = 60 * 60 * 1000;
const START_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 250;
const READY_REQUEST_TIMEOUT_MS = 2_000;

type InstanceType = NonNullable<ContainerStartupOptions["instance"]>;

/**
 * Environment variables copied from the Worker into the container process.
 * Anything not listed here stays inside the Worker on purpose.
 */
const CONTAINER_ENV_KEYS = [
  "MCP_AUTH_TOKEN",
  "PUBLIC_BASE_URL",
  "ROBLOX_MCP_SERVER_NAME",
  "HTTP_POLL_TIMEOUT_MS",
  "CUSTOM_AI_API_KEY",
  "CUSTOM_AI_API_VERSION",
  "CUSTOM_AI_AUTH_HEADER",
  "CUSTOM_AI_AUTH_TYPE",
  "CUSTOM_AI_BASE_URL",
  "CUSTOM_AI_BEARER_TOKEN",
  "CUSTOM_AI_MAX_TOKENS",
  "CUSTOM_AI_MODEL",
  "CUSTOM_AI_THINKING_BUDGET",
  "CUSTOM_AI_THINKING_ENABLED",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_BASE_URL",
  "DEEPSEEK_MAX_TOKENS",
  "DEEPSEEK_MODEL",
] as const;

export interface Env {
  /** Durable Object namespace backing the bridge container. */
  ROBLOX_MCP: DurableObjectNamespace<RobloxMcpContainer>;
  /** Optional container size: lite | basic | standard-1 … standard-4. */
  CONTAINER_INSTANCE_TYPE?: string;
  /** Idle time before the container is put to sleep, in milliseconds. */
  CONTAINER_IDLE_TIMEOUT_MS?: string;
  MCP_AUTH_TOKEN?: string;
  PUBLIC_BASE_URL?: string;
  ROBLOX_MCP_SERVER_NAME?: string;
  HTTP_POLL_TIMEOUT_MS?: string;
  CUSTOM_AI_API_KEY?: string;
  CUSTOM_AI_API_VERSION?: string;
  CUSTOM_AI_AUTH_HEADER?: string;
  CUSTOM_AI_AUTH_TYPE?: string;
  CUSTOM_AI_BASE_URL?: string;
  CUSTOM_AI_BEARER_TOKEN?: string;
  CUSTOM_AI_MAX_TOKENS?: string;
  CUSTOM_AI_MODEL?: string;
  CUSTOM_AI_THINKING_BUDGET?: string;
  CUSTOM_AI_THINKING_ENABLED?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MAX_TOKENS?: string;
  DEEPSEEK_MODEL?: string;
}

function parseIdleTimeout(env: Env): number {
  const configured = Number.parseInt(env.CONTAINER_IDLE_TIMEOUT_MS ?? "", 10);
  if (!Number.isFinite(configured) || configured < 60_000) {
    return DEFAULT_IDLE_TIMEOUT_MS;
  }
  return configured;
}

function instanceType(env: Env): InstanceType {
  const configured = (env.CONTAINER_INSTANCE_TYPE ?? "").trim();
  const known: InstanceType[] = [
    "lite",
    "basic",
    "standard-1",
    "standard-2",
    "standard-3",
    "standard-4",
  ];
  return (known as string[]).includes(configured) ? (configured as InstanceType) : "basic";
}

function containerEnv(env: Env): Record<string, string> {
  const out: Record<string, string> = { PORT: String(CONTAINER_PORT), NODE_ENV: "production" };
  for (const key of CONTAINER_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.length > 0) {
      out[key] = value;
    }
  }
  return out;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class RobloxMcpContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private monitoring: Promise<void> | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      // A Durable Object restart does not stop the container, so restore the
      // idle timer instead of letting the default window take over.
      void ctx.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(parseIdleTimeout(this.env)),
      );
      this.observeExit();
    }
  }

  async fetch(request: Request): Promise<Response> {
    try {
      await this.ensureStarted();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[cf] container failed to start:", message);
      return new Response(
        JSON.stringify({ error: "Roblox MCP container is still starting. Retry shortly.", detail: message }),
        {
          status: 503,
          headers: { "Content-Type": "application/json", "Retry-After": "5", "Cache-Control": "no-store" },
        },
      );
    }

    const container = this.ctx.container;
    if (!container) {
      return new Response(JSON.stringify({ error: "Container binding is not configured." }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // The container speaks plain HTTP, but the public hostname must survive the
    // hop: the bridge derives its OAuth issuer and loader URLs from the Host and
    // X-Forwarded-Proto headers.
    const url = new URL(request.url);
    url.protocol = "http:";
    const forwarded = new Request(url, request);
    forwarded.headers.set("x-forwarded-proto", "https");
    forwarded.headers.set("x-forwarded-host", url.host);
    const clientIp = request.headers.get("cf-connecting-ip");
    if (clientIp) {
      forwarded.headers.set("x-forwarded-for", clientIp);
    }

    try {
      return await container.getTcpPort(CONTAINER_PORT).fetch(forwarded);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[cf] container request failed:", message);
      return new Response(JSON.stringify({ error: "Roblox MCP container unavailable.", detail: message }), {
        status: 502,
        headers: { "Content-Type": "application/json", "Retry-After": "5", "Cache-Control": "no-store" },
      });
    }
  }

  /** Idle timeout in ms, exposed for `wrangler` RPC/debugging. */
  idleTimeoutMs(): number {
    return parseIdleTimeout(this.env);
  }

  private async ensureStarted(): Promise<void> {
    const container = this.ctx.container;
    if (!container) {
      throw new Error("Container binding is not configured.");
    }
    // Shares startup across concurrent requests, even after a failed attempt.
    this.starting ??= this.startAndWaitForPort(container).finally(() => {
      this.starting = undefined;
    });
    await this.starting;
  }

  private async startAndWaitForPort(container: Container): Promise<void> {
    if (!container.running) {
      const image = container.images.base;
      if (!image) {
        throw new Error('Container image "base" is missing from wrangler.jsonc.');
      }
      container.start({
        image,
        instance: instanceType(this.env),
        enableInternet: true,
        env: containerEnv(this.env),
      });
    }
    this.observeExit();
    await container.setInactivityTimeout(parseIdleTimeout(this.env));

    // `running` only means startup was requested, not that HTTP is accepting
    // connections yet, so poll the unauthenticated health route.
    const port = container.getTcpPort(CONTAINER_PORT);
    const deadline = Date.now() + START_TIMEOUT_MS;
    let lastError = "container did not become ready";
    while (Date.now() < deadline) {
      try {
        const response = await port.fetch("http://container/health", {
          signal: AbortSignal.timeout(READY_REQUEST_TIMEOUT_MS),
        });
        await response.body?.cancel();
        if (response.ok) {
          console.log(`[cf] container ready on port ${CONTAINER_PORT}`);
          return;
        }
        lastError = `health check returned ${response.status}`;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await sleep(READY_POLL_MS);
    }
    throw new Error(`Container did not become ready in ${START_TIMEOUT_MS}ms (${lastError})`);
  }

  private observeExit(): void {
    if (this.monitoring) return;
    const container = this.ctx.container;
    if (!container) return;
    this.monitoring = container
      .monitor()
      .then(() => console.log("[cf] container exited"))
      .catch((error: unknown) => console.error("[cf] container exited with error:", error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}

async function bridgeFetch(request: Request, env: Env): Promise<Response> {
  const stub = env.ROBLOX_MCP.get(env.ROBLOX_MCP.idFromName(BRIDGE_OBJECT_NAME));
  return stub.fetch(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Worker-level probe that never boots the container, so uptime monitors do
    // not pay for a cold start.
    if (url.pathname === "/__cloudflare/health") {
      return new Response(
        JSON.stringify({
          status: "ok",
          runtime: "cloudflare-workers",
          containerPort: CONTAINER_PORT,
          deployedAt: env.ROBLOX_MCP ? undefined : "missing-binding",
        }),
        { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }

    return bridgeFetch(request, env);
  },
} satisfies ExportedHandler<Env>;
