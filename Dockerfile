FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY adapters ./adapters
COPY config ./config
COPY orchestrator ./orchestrator
COPY schemas ./schemas
COPY scripts ./scripts
COPY hooks ./hooks

ENV PORT=8080
ENV AAL_RUNS_DIR=/data/runs
EXPOSE 8080

CMD ["node", "orchestrator/server.js"]
