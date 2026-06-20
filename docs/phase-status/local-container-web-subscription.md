# Local Container Test -- Web Subscription

How to exercise signup -> Stripe webhook -> wallet credit on a local machine, using the stub provider (no real AI spend). Scaffolded on branch `feat/phase10-compose-local-container`.

## What this wires

- `orchestrator/server.js` -- composition root (Node built-in `http`). Mounts the api-router (JWT-authenticated) and the Stripe webhook edge (raw-body signature check).
- `orchestrator/services.js` -- the six service ops the api-router dispatches, each scoped to the verified `tenantContext`.
- `orchestrator/tenant-store.js` -- file-backed Stripe customer <-> tenant map + sub tier (the webhook's `resolveTenant` / `setTier`).
- `scripts/mint-dev-jwt.js` -- dev-only HS256 token minter; also links a Stripe customer to a tenant.
- `scripts/dev-webhook.js` -- dev-only: POSTs a SIGNED Stripe event to the webhook edge with no Stripe CLI or account (the SDK signs the payload with the same secret the server verifies).
- `Dockerfile`, `app/Dockerfile`, `docker-compose.yml`, `.env.example`.

Provider calls use `adapters/stub.js`, so a run never touches a real Claude/Gemini/OpenAI key. Wallet credit is real (derived from the append-only tenant ledger).

## Prerequisites

- Docker + Docker Compose.
- Stripe CLI (`stripe`) logged in to a TEST-mode account.
- A Stripe TEST secret key (`sk_test_...`).

## Steps

1. Copy env and fill Stripe values:

   ```bash
   cp .env.example .env
   ```

   Set `STRIPE_SECRET_KEY`. Leave `STRIPE_WEBHOOK_SECRET` until step 3.

2. Start the webhook forwarder; it prints the signing secret:

   ```bash
   stripe listen --forward-to http://localhost:8080/stripe/webhook
   ```

   Copy the `whsec_...` into `.env` as `STRIPE_WEBHOOK_SECRET`.

3. Bring up the stack:

   ```bash
   docker compose up --build
   ```

   API on `http://localhost:8080`, web on `http://localhost:5173`.

4. Mint a dev JWT and link a Stripe test customer to the tenant (run inside the api container so it writes the shared volume's tenant store):

   ```bash
   docker compose exec api node scripts/mint-dev-jwt.js tenant-a cus_TEST123 pro
   ```

   Create `cus_TEST123` first via the Stripe dashboard or `stripe customers create`.

5. Check the starting wallet (expect `balanceUsd: 0`):

   ```bash
   TOKEN=<paste minted token>
   curl -s http://localhost:8080/wallet -H "Authorization: Bearer $TOKEN"
   ```

6. Drive a top-up payment to fire the webhook:

   ```bash
   stripe trigger payment_intent.succeeded \
     --add payment_intent:metadata.kind=topup \
     --add payment_intent:customer=cus_TEST123
   ```

7. Re-check the wallet -- `balanceUsd` reflects the credited amount, and `runsRemaining` recomputes.

## Offline path (no Stripe CLI, no Stripe account)

The webhook signature check is HMAC over the raw body + secret; it never calls the Stripe API. So the credit flow runs fully offline with a dummy secret key and a self-signed event.

```bash
export AAL_RUNS_DIR=$(mktemp -d)
export AAL_TENANT_STORE="$AAL_RUNS_DIR/tenant-store.json"
export JWT_SECRET=smoke-secret
export STRIPE_SECRET_KEY=sk_test_dummy
export STRIPE_WEBHOOK_SECRET=whsec_dev
export PORT=8096
node orchestrator/server.js &
TOKEN=$(node scripts/mint-dev-jwt.js tenant-a cus_DEV pro)
curl -s :8096/wallet -H "Authorization: Bearer $TOKEN"            # balanceUsd 0
AAL_WEBHOOK_URL=http://localhost:8096/stripe/webhook \
  node scripts/dev-webhook.js cus_DEV 25 evt_test_1               # 200 credited
curl -s :8096/wallet -H "Authorization: Bearer $TOKEN"            # balanceUsd 25
```

Re-running `dev-webhook.js` with the same event id credits once (idempotent). `createTopUp` (the API call that creates the PaymentIntent) still needs a real test key; this path proves crediting only.

## Verifies

- Wallet credited ONLY via the signature-verified webhook (C10-03). A replayed event credits once (idempotent on the Stripe event id).
- An unauthenticated `/wallet` returns 401 (fail closed).
- Cross-tenant isolation: a token for `tenant-a` never reads `tenant-b` rows (separate ledger namespaces).

## Still external (not in this scaffold)

- Real OAuth / magic-link issuance -- the dev JWT minter stands in.
- LiteLLM gateway + GCP Secret Manager -- stub provider stands in.
- Browser client real-fetch swap: `app/src/WalletDashboard.jsx` still mounts the in-process `mockBackend`. Point it at `VITE_API_BASE` with a real token to drive the API from the UI.
- Production tenant store (a DB row behind the data-access layer) -- the JSON file stands in.
