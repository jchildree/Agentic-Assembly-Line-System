# syntax=docker/dockerfile:1
# Multi-arch (linux/arm64 for the Raspberry Pi, linux/amd64 for CI). No native
# addons in the production dependency tree, so no build toolchain is needed.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY adapters ./adapters
COPY config ./config
COPY orchestrator ./orchestrator
COPY schemas ./schemas
COPY scripts ./scripts
COPY hooks ./hooks
COPY web ./web
COPY .claude/skills ./.claude/skills

RUN mkdir -p /data/runs /data/releases \
 && chown -R node:node /data /app

ENV PORT=8080
ENV AAL_RUNS_DIR=/data/runs
ENV RELEASES_DIR=/data/releases
EXPOSE 8080
VOLUME ["/data"]

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "orchestrator/server.js"]
