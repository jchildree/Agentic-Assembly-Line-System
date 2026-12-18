# Operations Runbook

## Deploy

1. Push to `main`. Render auto-deploys `aal-server` via `server/render.yaml`.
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

| ID | Criterion | Status |
|----|-----------|--------|
| C10-01 | Stranger can sign up via Google OAuth | Pending -- requires live Auth0 + deployed server |
| C10-02 | Trial credit ($3) granted on first login | Pending -- requires live Auth0 + deployed server |
| C10-03 | Wallet top-up via Stripe Checkout Session | Pending -- requires live Stripe + deployed server |
| C10-04 | Run starts with tenant-scoped virtual key | Pending -- requires live GATEWAY_URL |
| C10-05 | Cost cap enforced -- run aborts at cap | Pending -- requires live run |
| C10-06 | Electron app logs in with same Auth0 JWT | Pending -- requires built Electron app + live Auth0 |
| C10-07 | GET /health returns gateway: "up" | Verified locally (returns ok:true; gateway:up requires GATEWAY_URL) |
| C10-08 | npm test from repo root: all suites green | Verified 2026-08-27 -- 688 passed, 4 skipped (wire proofs) |
