import { Container } from "@cloudflare/containers";

export interface CloudflareEnv {
  MCP_CONTAINER: DurableObjectNamespace<McpContainer>;
  MCP_AUTH_TOKEN?: string;
  PUBLIC_BASE_URL?: string;
}

// The bridge listens on a single TCP port (dashboard + WebSocket bridge +
// MCP Streamable HTTP endpoint), matching `PORT` in the container image.
const CONTAINER_PORT = 16384;

// The Roblox client registry, MCP sessions and caches all live in process
// memory, so every request must reach the same container instance. Routing
// by a fixed name (never load-balancing across instances) guarantees that.
const CONTAINER_INSTANCE = "main";

export class McpContainer extends Container<CloudflareEnv> {
  defaultPort = CONTAINER_PORT;

  // Keep the container awake for a while after the last proxied request or
  // WebSocket message, then let Cloudflare sleep it to save resources.
  sleepAfter = "1h";

  constructor(ctx: DurableObjectState<{}>, env: CloudflareEnv) {
    super(ctx, env);
    this.envVars = {
      NODE_ENV: "production",
      PORT: String(CONTAINER_PORT),
      ROBLOX_MCP_HOME: "/app/data",
      // Requests arrive via the Cloudflare proxy (never loopback), so the
      // dashboard admin APIs authorize with MCP_AUTH_TOKEN instead of the
      // loopback-only in-process token. See src/http/local-admin.ts.
      MCP_ALLOW_REMOTE_ADMIN: "true",
      ...(env.MCP_AUTH_TOKEN ? { MCP_AUTH_TOKEN: env.MCP_AUTH_TOKEN } : {}),
      ...(env.PUBLIC_BASE_URL ? { PUBLIC_BASE_URL: env.PUBLIC_BASE_URL } : {}),
    };
  }
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const container = env.MCP_CONTAINER.getByName(CONTAINER_INSTANCE);
    // Container.fetch() proxies HTTP and upgrades WebSockets to the
    // container on defaultPort, starting the container if needed.
    return container.fetch(request);
  },
};
