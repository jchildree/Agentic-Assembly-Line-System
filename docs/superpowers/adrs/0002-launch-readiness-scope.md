# ADR-0002: Launch Readiness Scope (greensidegaming.org)

## Status
Accepted (Owner confirmed scope, 2026-12-17)

## Context
Owner wants the Agentic Assembly Line (Ourobores) live on greensidegaming.org as BOTH a
hosted service and a downloadable desktop app. A review of the codebase (this session)
found the commercial layer is not launch-safe: two competing HTTP servers, stub-only
adapters, unscoped run routes, an insecure JWT default, flat-file money ledger on
ephemeral disk, a Dockerfile that omits server/web, and stale project docs.
Note: ADR-0001 in this directory is the skill-dispatcher ADR; this file continues the
sequence. Vault ADRs (ADR-013) are a separate, vault-canonical series; this one is a
planning-scope record only.

Intake answers (Owner):
- Surface: both at launch (hosted service + signed Electron installers).
- Backend: `orchestrator/server.js` is the single canonical server.
- Storage: Postgres on Neon for ledger and tenant state.
- Hosting: portable Docker image + `render.yaml`; production likely Docker behind a
  Cloudflare proxy (to be confirmed at deploy time).

## Decision
Seven top-level sections, coarsest cut:

1. **Server consolidation** - fold Auth0 JWKS/RS256, static web serving, /health from
   `server/index.js` into `orchestrator/server.js`; delete `server/index.js`; one webhook
   path; real adapters replace `stubAdapters()`; wire `/runs` POST + resume.
2. **Security hardening** - fail-closed JWT secret in prod, audience/issuer checks, JWKS
   refresh on unknown kid, CORS allow-list, body size limits, rate limits on auth routes,
   generic error bodies, tenant-scoped `/runs`, top-up validation and idempotency.
3. **Data and billing (Neon)** - Postgres schema; tenant store, wallet, ledger on DB;
   transactional idempotent credit and debit; integer micro-dollar money; pricing audit
   (per-1K vs per-1M) and margin verification; migration from flat files.
4. **Deploy and infra** - fix Dockerfile (+ .dockerignore, web build), compose, render.yaml
   env/disk/vars, Cloudflare proxy notes, health/Sentry, secrets, CI expansion.
5. **Web client** - web UI build served by the canonical server, runtime config, auth flow,
   wallet/top-up UX against hardened API.
6. **Desktop app release** - Electron hardening (CSP, nav blocking, keychain failure
   surfacing), required Auth0 config, signed/notarized installers, updater feed on
   greensidegaming.org, download page.
7. **Repo and docs hygiene** - rewrite CLAUDE.md/AGENTS.md (drop `[[SETUP]]`/`[[CLAUDE]]`,
   add hosted-layer + commands + single-test example, fix stale counts), repo-root cleanup,
   gitignore, remove stray settings.

Section 7 has no dependencies and can run in wave 0. Section 3 gates billing-dependent
parts of 1, 2 and 5. Section 6 depends on 1 (stable API) and 2 (auth config).

## Consequences
- Excludes: new product features, new LLM providers, multi-region, SSO beyond Auth0,
  mobile.
- Hosted service must not take real money until sections 2 and 3 pass verification.
- Open items to resolve during decomposition: Auth0 audience/API setup, Neon project
  provisioning, code-signing certificates (Windows/Mac), final production host.
- Plans follow parallel-wave-planning format; leaf plans sized ~100k tokens.
