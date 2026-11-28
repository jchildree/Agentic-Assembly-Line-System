# Wave Plans Orchestration Index

Audited 2026-08-25. Status reflects actual codebase state on feat/ouroboros-console.

## Wave Status

| Plan | Wave | Title | Status |
|------|------|-------|--------|
| 01 | 1 | Console Restoration Phases A+B | COMPLETE |
| 02 | 1 | Backend Completeness + Small Fixes | COMPLETE |
| 03 | 2 | Console Restoration Phases C+D | COMPLETE |
| 04 | 3 | Auth0 Production OAuth + Web App Deployment | COMPLETE |
| 05 | 3 | Electron Packaging | COMPLETE |
| 06 | 4 | LiteLLM + GCP Secret Manager Setup Scripts | COMPLETE |
| 07 | 4 | Landing Page + Web Onboarding Flow | COMPLETE |
| 08 | 5 | Monitoring, Ops, and Production Launch | PARTIAL |

## What Remains

### Plan 08 (Task 6 pending)

See `2026-08-23-08-monitoring-launch.md` for full task detail.

1. Install `@sentry/node` -- DONE
2. Sentry init + improve `GET /health` to probe GATEWAY_URL (returns `{ ok, version, gateway }`) -- DONE
3. `server/alerts.js` -- low-balance Slack notifier -- DONE
4. `scripts/stripe-bootstrap.js` -- idempotent Stripe product/price/webhook setup with `--dry-run` -- DONE
5. `docs/OPERATIONS.md` -- deploy runbook + Phase 10 DoD table (C10-01 through C10-08) -- DONE
6. End-to-end DoD verification -- PARTIAL: C10-07 and C10-08 verified locally; C10-01 through C10-06 require live deployed stack (Auth0, Stripe, Electron)

## Execution Order

```text
Parallel (no file conflicts):
  - Plan 08 Task 1: npm install @sentry/node
  - Plan 08 Task 3: server/alerts.js + alerts.test.js
  - Plan 08 Task 4: scripts/stripe-bootstrap.js

Sequential (after parallel batch):
  - Plan 08 Task 2: Sentry init + GET /health in server/index.js
  - Plan 08 Task 5: docs/OPERATIONS.md
  - Plan 08 Task 6: E2E DoD verification
```

## Definition of Done (full launch)

- `npm test` green
- `node server/index.js` + `curl localhost:3000/health` returns `{ ok: true, gateway: "..." }`
- `node scripts/stripe-bootstrap.js --dry-run` prints plan, no API calls
- `cd app && npm run build` succeeds
- `docs/OPERATIONS.md` C10-01 through C10-08 rows filled with verified dates and Owner sign-off
