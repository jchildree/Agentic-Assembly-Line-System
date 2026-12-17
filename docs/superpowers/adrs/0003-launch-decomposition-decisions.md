# ADR-0003: Launch Decomposition Decisions

## Status
Accepted (planning-level; owner items in INDEX.md still open)

## Context
Decomposing ADR-0002 produced 34 leaf plans under `docs/superpowers/plans/ras-launch/`.
Splits that reflect real architectural choices are recorded here. Size-only splits are not.

## Decision
1. Single writer lane for `orchestrator/server.js`. Seven plans edit it, so they run in sequence
   (S1a, S1b, S1c, S1d, S1e, S1f, X1, D9, S1g, D11, I1) while other lanes run in parallel.
2. Money becomes integer micro-dollars (M1) before any pricing, wallet or Postgres work. The float
   `round2` path is retired. Pricing rates are model-keyed and stored in micro-USD.
3. Storage sits behind one interface with a file backend (tests, local) and a Postgres backend
   (production). `createStore()` returns `{ kind, ledger, tenants, close }`. The same contract suite
   runs against both.
4. Idempotency is enforced by a unique `(tenant_id, idem_key)` index, not by scanning the ledger.
   Run debits key on `runId:phase:ordinal`.
5. Auth0 verification uses RS256 with a JWKS kid cache and refresh on unknown kid, in one module.
   Security hardening reuses it. Auth code exchange uses openid-client v6 APIs.
6. The web client stays a static UMD page set served by the canonical server. The Vite config is
   removed from the web path because it builds the Electron app.
7. The desktop update feed is a static route on the canonical server backed by `/data/releases`
   (R2 deferred). Signing mode logic lives in one place (A2) and the release workflow consumes it.
8. `server/` is deleted only after the edge port and run wiring are verified over HTTP.

## Consequences
- Plans X1, W1 and I1 need the pre-execution edits listed in INDEX.md before they run.
- Production money handling is blocked until M2 verifies Gemini and OpenAI rates and E1-E3 pass.
- Moving the feed to R2 later supersedes item 7 with a new ADR.
