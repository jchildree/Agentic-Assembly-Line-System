# Operations Runbook

## Deploy

1. Push to `main`. If Render is in use, it deploys `aal-backend` from the root `render.yaml` (Docker). Primary production is the Pi plus Cloudflare Tunnel; see docs/deploy.
2. Verify: `curl https://your-app.onrender.com/health` returns `{ "ok": true }`.
   `gateway` is `"up"` (LiteLLM reachable), `"down"` (unreachable), or `"unconfigured"` (GATEWAY_URL not set -- not an alert condition).
3. If `gateway` is `"down"`, SSH into the LiteLLM host and run:
   `docker-compose -f infra/docker-compose.litellm.yml restart`

## First-time Stripe setup

Run once after deploying to a new Stripe account:

```bash
STRIPE_SECRET_KEY=sk_live_... APP_BASE_URL=https://api.greensidegaming.org \
  node scripts/stripe-bootstrap.js
```

Copy the printed webhook secret to `STRIPE_WEBHOOK_SECRET` in the production env (Pi compose env file or Render).

## Key rotation

```bash
GCP_PROJECT=my-project GCP_SERVICE_ACCOUNT=sa@... \
  ANTHROPIC_API_KEY=sk-ant-new... ./infra/rotate-keys.sh aal-anthropic-key sk-ant-new...
```

Restart LiteLLM after rotation:

```bash
docker-compose -f infra/docker-compose.litellm.yml restart litellm
```

## Low-balance alerts

Tenant wallets below $2 trigger a Slack message to `OPERATOR_SLACK_URL`. Response:

- Contact the tenant if balance is zero and a run is in progress (run aborts at cap).
- No action needed for inactive tenants.

## Stripe dashboard links

- Subscriptions: https://dashboard.stripe.com/subscriptions
- Payments: https://dashboard.stripe.com/payments
- Webhook logs: https://dashboard.stripe.com/webhooks

## Sentry

Errors flow to the DSN set in `SENTRY_DSN`. Triage at https://sentry.io.
Priority tags: `auth_error`, `stripe_error`, `gateway_error`.

## Rollback

```bash
git revert HEAD && git push origin main
```

Render redeploys automatically. The wallet ledger is append-only -- no data-layer rollback needed.

## Phase 10 success criteria

IDs and wording match `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` and `orchestrator/test/c10-criteria.test.js`.

| ID | Criterion | Local evidence (2026-12-19) | Live check |
|----|-----------|-----------------------------|------------|
| C10-01 | No real provider key reachable from any client; gateway-only custody | c10-criteria.test.js | Pending: inspect deployed web and signed app for keys |
| C10-02 | Cross-tenant read impossible (fails closed) | c10-criteria.test.js, tenant-scope.test.js, security-tenant-runs.test.js | Pending: two-account check on deployed stack |
| C10-03 | Wallet credited only via verified Stripe webhook; no double-credit on replay | c10-criteria.test.js, stripe-webhook-topup.test.js, billing e2e on real Postgres | Pending: Stripe test-mode top-up |
| C10-04 | Run pauses at phase boundary on cap-hit and resumes after top-up | c10-criteria.test.js, cap-guard.test.js | Pending: real run |
| C10-05 | Three spend ceilings independently enforced | c10-criteria.test.js, daily-ceiling.test.js | Pending: needs live GATEWAY_URL key budget |
| C10-06 | Sub price >= infra floor; included quota guard holds | c10-criteria.test.js | Owner: confirm final price |
| C10-07 | Per-provider attribution reconciles against provider invoices | c10-criteria.test.js | Pending: compare against real provider invoices |
| C10-08 | Desktop delivers Claude-Code UX with JWT-only auth, no local key | c10-criteria.test.js, app/electron token tests | Pending: signed build + Auth0 |

Owner sign-off: pending for all rows (no live stack yet).

## Launch smoke checks

| Check | Status |
|-------|--------|
| Stranger can sign up via Google OAuth (Auth0) | Local auth0-exchange and auth0-jwks tests pass. Live: pending |
| Trial credit ($3) granted on first login | Local trial-credit.test.js passes. Live: pending |
| GET /health returns ok:true and db:up | Verified locally 2026-12-19. gateway:up needs GATEWAY_URL |
| npm test from repo root green | Verified 2026-12-19: 1515 passed, 13 skipped, 0 failed (154 suites, real Postgres via TEST_DATABASE_URL) |
