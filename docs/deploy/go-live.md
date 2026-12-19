# Go-Live Checklist (greensidegaming.org)

Everything below needs your accounts, hardware or certificates. The code side is done and tested
(1521 Jest tests against real Postgres 16, web static check, secret scan, Docker image boot smoke).
Do the steps in order. Detailed procedures are in `docs/deploy/pi-cloudflare.md`,
`docs/release/signing.md`, `docs/release/desktop-release.md` and `docs/release/RELEASING.md`.

## 1. Accounts and secrets

1. Neon: create a project and a pooled connection string (`sslmode=require`). Put it in `DATABASE_URL`.
2. Auth0: create an API (its identifier is `AUTH0_AUDIENCE`), a SPA app for the web client and a native
   app for the desktop client with callback URLs from `docs/deploy/pi-cloudflare.md`.
3. Stripe: live keys `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Create a webhook endpoint
   `https://api.greensidegaming.org/stripe/webhook` subscribed to `payment_intent.succeeded` only.
4. Provider keys: `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`.
5. Sentry DSN (optional), `JWT_SECRET` only if you use HS256 (prefer Auth0).

## 2. Pi and Cloudflare

1. Install Docker on the Pi, copy `infra/docker-compose.pi.yml` and `.env.production.example` as `.env`.
2. Create the cloudflared tunnel for `api.greensidegaming.org` -> `http://localhost:8080`.
3. Keep the container bound to 127.0.0.1 and `AAL_TRUST_PROXY=cloudflare`. Firewall: deny incoming except ssh.
4. `npm run db:migrate` against Neon, then start the stack. Check `/health` shows `db: up`.

## 3. Decisions to make

- `AAL_RUN_START_FEE_USD` (default 0.5, set 0 to disable) and the 15 percent markup (`AAL_MARGIN_MULTIPLIER=1.15`).
  After Stripe fees net margin on a top-up is roughly 4 to 10 percent; consider a higher multiplier or a $10 minimum.
- Web client minimum top-up is $10 and the server minimum is $5: align them.
- "Free trial" copy on the web home page: wire `trial-credit.js` or remove the copy.
- Update-feed checksum is SHA-512 (electron-builder), not SHA-256; macOS updater artifact is `.zip`.
- Real Gemini model behaviour (`googleSearch` grounding, thinking config on `gemini-3.1-flash-lite` and
  `gemini-3.8-flash`): run `orchestrator/test/gemini-wire-proof.test.js` with a real key. `gemini-3.8-flash`
  is priced at its 2027 rate.
- OpenAI models replaced 2026-12-19: `o3-mini` -> `gpt-5.6-sol` ($5/$30), `gpt-image-1` -> `gpt-image-2.5-sunburst`, `gpt-4o-mini` -> `gpt-6-luna`, `gpt-4o` -> `gpt-6.1-terra` (OpenAI lists gpt-6-luna for both; terra keeps QA High a step up). Image cost is an ESTIMATE (no published per-image price; $30/MTok at high-quality token counts). Check real spend on the first QA image runs and tighten `IMAGE_RATES_MICROS`.

## 4. Verify before taking money

1. Stripe test mode first: `stripe listen --forward-to https://api.greensidegaming.org/stripe/webhook`,
   top up with a test card, confirm exactly one credit, replay the event, confirm no second credit.
2. Two accounts: confirm tenant A cannot read tenant B runs or wallet.
3. Run a real pipeline with a small cap and confirm the debit equals provider cost x 1.15.
4. Existing flat-file data: `npm run migrate:flat-files` (dry run), supply a tenant mapping file, review the
   drift report, then apply.
5. Switch Stripe to live keys.

## 5. Desktop app

1. Buy or obtain signing certs (Windows via Azure Trusted Signing, macOS Developer ID and notarization key).
2. Add the GitHub secrets listed in `docs/release/signing.md`, tag a release, review the draft.
3. Publish the artifacts to the Pi with `scripts/upload-release.js`, then purge the Cloudflare cache.
4. Open `https://api.greensidegaming.org/web/download.html` and install on a clean machine; confirm auto-update.
5. Run the Electron GUI smoke test (CSP console check, "cannot start" dialog with missing config).

## 6. Known follow-ups

- `orchestrator/snapshot.js` is still used by services; retiring it in favour of the Postgres runs repository
  was deferred.
- No `store.close` on shutdown; the Postgres pool is not drained.
- `vite.web.config.js` is unused; delete with the one test assertion that reads it.
- Do not run Jest in parallel against one Postgres database; use `--runInBand`.
