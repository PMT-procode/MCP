# syntax=docker/dockerfile:1
#
# Roblox MCP bridge image.
#
# Runs on any Node 20+ host (Docker, Railway, Render) and is the image that
# Cloudflare Containers builds from `wrangler.jsonc`. Build for the architecture
# you deploy to; Cloudflare Containers require linux/amd64:
#
#   docker build --platform linux/amd64 -t roblox-mcp .
#
# Node 22 LTS: the app targets ES2022 and current tooling (wrangler, miniflare,
# undici) requires >= 22.19, so the image stays warning-free.
#
# The bridge listens on $PORT (default 16384) on 0.0.0.0 and serves:
#   /health                  unauthenticated liveness probe
#   /mcp                     MCP Streamable HTTP endpoint
#   /mobile-connector.luau   Roblox executor loader
#   /                        dashboard

FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    PORT=16384 \
    HOME=/app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/connector.luau ./connector.luau
COPY --from=build /app/mobile-connector.luau ./mobile-connector.luau
COPY --from=build /app/mobile-probe.luau ./mobile-probe.luau
COPY --from=build /app/LICENSE ./LICENSE

# Bridge + dashboard + Roblox relay all share one port.
EXPOSE 16384

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||16384)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# HTTP mode serves the MCP endpoint, bridge, dashboard, and loaders together.
CMD ["node", "dist/index.js", "--http"]
