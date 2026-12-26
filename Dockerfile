# syntax=docker/dockerfile:1
FROM node:22-slim

WORKDIR /app

# The bridge serves the dashboard, WebSocket bridge and MCP HTTP endpoint
# on this single port (src/config.ts reads $PORT, default 16384).
ENV PORT=16384

# Install dependencies first for better layer caching. The TypeScript build
# needs devDependencies, so force-include them. --ignore-scripts skips the
# bun-based "prepare" hook; `npm run build` below is the real build step.
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --ignore-scripts --include=dev --no-audit --no-fund; \
    else \
      npm install --ignore-scripts --include=dev --no-audit --no-fund; \
    fi

# Copy the source (see .dockerignore) and build. Failures must fail the
# image build — never mask them.
COPY . .
RUN npm run build && mkdir -p /app/data

ENV NODE_ENV=production \
    ROBLOX_MCP_HOME=/app/data

EXPOSE 16384
STOPSIGNAL SIGTERM

# HTTP mode: dashboard + WebSocket bridge + MCP Streamable HTTP on $PORT.
CMD ["node", "dist/index.js", "--http"]
