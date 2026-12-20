# Launch Readiness - Orchestration Index

Source: ADR-0002 (scope), ADR-0003 (decomposition decisions). 34 leaf plans, 7 sections.
All paths below are relative to `docs/superpowers/plans/ras-launch/`.
Run order is by wave. Plans inside one lane are SEQUENTIAL because they edit the same file.
Plans in different lanes of the same wave are parallel-safe unless a collision is listed.

## Leaf plans

| ID | Plan | Section |
|----|------|---------|
| H1 | s7-repo-docs-hygiene.md | s7 |
| M1 | s3-neon-data-billing/money-pricing-audit/money-micros-and-pricing/micro-dollar-helpers.md | s3 |
| M2 | s3-neon-data-billing/money-pricing-audit/money-micros-and-pricing/pricing-truth-audit.md | s3 |
| M3 | s3-neon-data-billing/money-pricing-audit/margin-debit-consistency.md | s3 |
| D1 | s3-neon-data-billing/storage-interface-schema/storage-interface-file-backend.md | s3 |
| D2 | s3-neon-data-billing/storage-interface-schema/neon-schema-migrations.md | s3 |
| D3 | s3-neon-data-billing/postgres-backend-wallet/pg-pool-wallet-ledger.md | s3 |
| D4 | s3-neon-data-billing/postgres-backend-wallet/pg-tenant-stripe-runs-store/tenant-stripe-mapping.md | s3 |
| D5 | s3-neon-data-billing/postgres-backend-wallet/pg-tenant-stripe-runs-store/runs-repository.md | s3 |
| D6 | s3-neon-data-billing/postgres-backend-wallet/pg-contract-concurrency-tests.md | s3 |
| D7 | s3-neon-data-billing/server-wiring-data-migration/storage-factory-consumers/storage-contract-and-factory.md | s3 |
| D8 | s3-neon-data-billing/server-wiring-data-migration/storage-factory-consumers/debit-idempotency-key-design.md | s3 |
| D9 | s3-neon-data-billing/server-wiring-data-migration/storage-factory-consumers/webhook-and-api-rewire.md | s3 |
| D10 | s3-neon-data-billing/server-wiring-data-migration/flat-file-migration-script.md | s3 |
| D11 | s3-neon-data-billing/server-wiring-data-migration/health-env-render-config.md | s3 |
| E1 | s3-neon-data-billing/server-wiring-data-migration/e2e-billing-integration-test/stripe-webhook-replay-harness.md | s3 |
| E2 | s3-neon-data-billing/server-wiring-data-migration/e2e-billing-integration-test/run-debit-idempotency-and-balance-guard.md | s3 |
| E3 | s3-neon-data-billing/server-wiring-data-migration/e2e-billing-integration-test/migration-dry-run-zero-drift.md | s3 |
| P1 | s2b-stripe-checkout-topup.md | s2 |
| S1a | s1-server-consolidation/edge-port/web-health-static.md | s1 |
| S1b | s1-server-consolidation/edge-port/jwks-auth.md | s1 |
| S1c | s1-server-consolidation/edge-port/auth-exchange-routes.md | s1 |
| S1d | s1-server-consolidation/edge-port/alerts-list-runs-sentry.md | s1 |
| S1e | s1-server-consolidation/adapters-runs-cleanup/adapter-factory.md | s1 |
| S1f | s1-server-consolidation/adapters-runs-cleanup/run-wiring-verification.md | s1 |
| S1g | s1-server-consolidation/adapters-runs-cleanup/delete-server-and-deploy-config.md | s1 |
| X1 | s2-security-hardening.md | s2 |
| I1 | s4-deploy-infra.md | s4 |
| W1 | s5-web-client.md | s5 |
| A1 | s6-desktop-release/app-hardening-config.md | s6 |
| A2 | s6-desktop-release/signing-notarization.md | s6 |
| A3 | s6-desktop-release/update-feed-publish/desktop-updater-client.md | s6 |
| A4 | s6-desktop-release/update-feed-publish/feed-server-and-publish.md | s6 |
| A5 | s6-desktop-release/release-ci-download-docs/release-workflow.md | s6 |
| A6 | s6-desktop-release/release-ci-download-docs/download-and-docs.md | s6 |

## Waves

Lane SERVER = every plan that edits `orchestrator/server.js` (single writer at a time).
Order inside SERVER: S1a, S1b, S1c, S1d, S1e, S1f, X1, D9, S1g, D11, I1.

| Wave | Parallel lanes | Gate to enter |
|------|----------------|---------------|
| 0 | H1; M1; D2; A2 | none |
| 1 | SERVER: S1a then S1b; M2 (needs M1); D1 (needs M1); A1 (needs X1 config names, see Owner decisions) | wave 0 green |
| 2 | SERVER: S1c, S1d, S1e, S1f; D3 (needs M1, D1, D2); M3 (needs M2); A4 (needs S1a static hook) | wave 1 green |
| 3 | SERVER: X1; D4, D5 (need D3); D8 (needs D1, M3); A3 (needs X1) | wave 2 green |
| 4 | SERVER: D9, D7 first if factory not yet merged; D6 (needs D3-D5); D10 (needs D7); E1 (needs D9) | wave 3 green |
| 5 | SERVER: S1g, D11, I1; E2 (needs D8, D9); E3 (needs D10); A5 (needs A2, A4); W1 (needs S1, X1, D9) | wave 4 green |
| 6 | A6 (needs A5, W1) | wave 5 green |

D7 is the storage-factory seam. D7 must merge before D9, D10 and D11. If the order above
puts D9 first, run D7 in the same wave ahead of it.

After each wave: run `stitch` over adjacent plan pairs, then `npm test` and verify actual
output (CLAUDE.md rule: exit 0 is not a pass).

## Collision rules

- `orchestrator/server.js`: SERVER lane only. Never two plans in the same wave at once.
- `package.json`: S1c (openid-client), D2/D3 (pg), A5 (scripts), S1g (scripts). Rebase before each.
- `render.yaml` and `Dockerfile`: owned by I1. S1g must only create the root file skeleton the
  plan names and delete `server/`; I1 supersedes its Dockerfile and render.yaml content.
- `orchestrator/wallet.js`: M3, E2, D3 (pg twin). Order M3, D3, E2.
- `orchestrator/api-router.js` and `services.js`: S1f, X1, D9, E2. Order as in SERVER lane.
- `app/main.js`: A1, A3. A1 first.
- `.github/workflows/`: I1 (ci.yml), A5 (release-desktop.yml). Different files, parallel-safe.

## Pre-execution edits (plan conflicts found during decomposition)

1. X1 Task 3 creates `orchestrator/security/auth0-verifier.js`, duplicating S1b `jwks-auth`.
   Delete X1 Task 3. X1 must reuse the S1b verifier and add only audience/issuer options.
2. S1b makes `buildDeps` async. X1, W1 and I1 assume it is sync. Update their callers to await.
3. S1c: `server/auth.js` uses openid-client v5 `Issuer`; installed ^6.8.7 has none. S1c Task 1
   gates on installed exports. Do not port `server/auth.js` literally.
4. S1g and X1 both sketch `require('../server')`. Remove; `server/` is deleted by S1g.
5. D8 debit names (`debitWalletMicros` vs `debitWallet`) disagree across M3, D3, D8, E2.
   Freeze one name in M3 before wave 3; D3 and D8 use it.
6. `createStore` factory signature is not frozen. D7 defines it; D3-D5, D8-D11 consume it. Freeze
   `{ kind, ledger, tenants, close }` and `resolveTenantByStripeCustomer`.
7. W1 drops the Vite config (it builds the Electron app) and makes `build:web` a static check.
   I1 Docker build must call the same script and must not assume Vite output.

## Seam contracts (summary)

| Producer | Consumer | Contract |
|----------|----------|----------|
| M1 | M2, M3, D1, D3 | `orchestrator/money-math.js` integer micro-dollar helpers (`toMicros`, `fromMicros`) |
| M2 | M3 | `config/pricing.js` micro-USD per-model rates |
| D1 | D3-D5, D7 | storage interface + shared contract suite |
| D2 | D3-D5, D10 | SQL migrations + `runMigrations` |
| D7 | D8-D11 | `createStore()` returns `{ kind, ledger, tenants, close }` |
| S1a | A4, W1, I1 | static `/web`, `/web/config.js`, `GET /health` |
| S1b | X1, W1 | Auth0 verifier with kid cache and refresh-on-unknown-kid |
| A2 | A5 | `verify-signature.js`, signing-mode logic |
| A4 | A3, A5 | release feed URL layout, `latest*.yml` rules |
| A5 | A6 | feed format and release workflow outputs |

8. M1 shipped `orchestrator/money-math.js` with `fromMicros` returning a decimal string and
   `applyMargin(micros, marginRatio)` as micros/(1-ratio). M2 and D1 now carry SEAM OVERRIDE notes.
   M3 still assumes `orchestrator/money-micros.js`, `isMicros` and a 1.5x multiplier `applyMargin`.
   OPEN: decide ratio vs multiplier before wave 2 (M3). Margin multiplier 1.5 is a 33% margin ratio.

9. Owner decisions (wave 2): margin multiplier 1.15 (15% markup; default in server.js buildDeps); API and
   update feed at `https://api.greensidegaming.org` via Cloudflare Tunnel to a Raspberry Pi (not moved yet);
   marketing/download site stays at greensidegaming.org. I1 must build an arm64 Docker image and a Pi
   runbook (cloudflared, systemd or compose); render.yaml becomes optional. A4 moved into the SERVER lane.
   Gemini adapters remapped to current models in wave 2 (pricing lane).

10. Wave 2 scars for wave 3: D3 `pg-wallet.js` debit does not telescope (needs priorCumulativeMicros and
    cumulative columns) and ledger_entries has no provider/model/token columns (needs migration 0005);
    storage interface/file-backend must add priorCumulativeMicros; services.js/api-router still read USD
    balanceOf; scripts/stripe-bootstrap.js prints stale /webhooks/stripe; real adapters now default, so
    prod needs GEMINI/ANTHROPIC/OPENAI keys or AAL_ADAPTERS=stub; server/index.js still exists (S1g deletes).

11. Wave 3 carry-forward: Docker Desktop was down, so migrations 0005/0006 and all pg suites (D3-D5, D8)
    have NOT run against real Postgres; run before wave 4. No createStore factory exists yet (D7 creates it;
    swap the default in orchestrator/index.js). D5 Task 6 deferred. Auto tenant ids are now
    `u-<slug>-<10hex sha256(sub)>` (D10 migration must map old ids). getRun keeps 200 found:false. File
    wallet overdraft case still skipped. Prod env: NODE_ENV=production, JWT_SECRET or AUTH0_DOMAIN+AUTH0_AUDIENCE,
    AAL_TRUST_PROXY=cloudflare, origin port reachable only via the Tunnel (I1).

12. STITCH (waves 0-3) scars still open:
    a. NEW PLAN NEEDED (P1, before W1 in wave 5): no working production top-up path. `services.createTopUp`
       confirms an off-session PaymentIntent with `stripeTestPaymentMethod` (default `pm_card_visa`, a Stripe TEST
       token) for a customer that nothing ever creates or links (`tenantStore.customerIdFor` is always null for
       new users). The old `server/index.js` used Checkout Sessions, which is not ported. Needed: Stripe customer
       creation + link to tenant, Checkout Session (mode payment) with `payment_intent_data.metadata.kind=topup`
       and tenant id, return `session.url`, webhook crediting by `event.id`, success/cancel pages, E1 replay test.
    b. Orphaned `server/` (index.js, alerts.js, list-runs.js, auth.js, render.yaml) duplicates orchestrator/ code
       and still routes the stale `/webhooks/stripe`; also `.projects/state.local.json` start_command
       `node server/index.js`. Deleted by S1g (wave 5); update that file too.
    c. Half-migration: `wallet.js` USD wrappers (`balanceOf`) still read by services.js and runs-estimator.js;
       debit rows carry both `marked_up_price_micros` and `marked_up_micros`. Finish in D9.
    d. CORS allow-list includes the literal `null` origin for the Electron file:// renderer. Auth is Bearer
       tokens (no cookies), so risk is low; revisit when the app loads via a custom protocol.

13. STITCH (waves 4-6) clean: S1a->W1/I1, D7->D8-D11, A2/A4->A5->A6, P1->W1 seams verified against the
    tree (no stale server/ refs, feed layout matches download.js and electron-builder, release workflow
    paths resolve). One scar fixed: migration-drift.test.js ensureSchema defaulted to TLS while the rest
    default to PG_SSL=disable. Without TEST_DATABASE_URL, pg-contract.test.js throws by design (D6); set it
    for the full suite (1515 pass, 13 skipped, 0 fail).

## Owner decisions required before or during execution

1. Debit idempotency key: plan sets `runId:phase:ordinal`. Confirm the re-debit rule when a
   phase is resumed (D8).
2. Run-start fee: default 0.5 USD in E2. Confirm amount.
3. Postgres tenant methods and `setTier` schema assumption flagged unowned (D7). Confirm.
4. Pricing: Claude rates were found understated 1000x. Gemini and OpenAI rates are UNVERIFIED
   (M2 needs a live check of provider price pages). Do not charge real money until done.
5. Update feed host: plan chooses the Render disk at `/data/releases` (R2 deferred). With Docker
   behind Cloudflare you may prefer R2 or a bind mount. Confirm (A4).
6. Download page: electron-builder `latest.yml` carries SHA-512, not the SHA-256 you asked for,
   and the macOS updater artifact is `.zip` not `.dmg`. Accept or change (A6).
7. Code-signing certificates (Windows, macOS) do not exist yet. A2 includes acquisition steps
   with external lead time. Start now.
8. Auth0 API (audience) and a Neon project must be provisioned before wave 3 and wave 4.
9. Production host: Docker behind Cloudflare (your note) vs `render.yaml`. I1 builds both;
   confirm which is primary and set Cloudflare real-client-IP header for rate limiting.
10. `.claude/settings.json` has an uncommitted edit on this branch and global
    `~/.claude/settings.json` edits are blocked in auto mode. H1 will not touch them; you do.

## Status tracker

Update after each plan. States: todo, running, done, stitched, blocked.

| ID | State | Notes |
|----|-------|-------|
| H1 | done | wave 0, tests green (751 pass); uncommitted: no git identity |
| M1 | done | wave 0, tests green (751 pass); uncommitted: no git identity |
| D2 | done | wave 0, tests green (751 pass); uncommitted: no git identity |
| A2 | done | wave 0, tests green (751 pass); uncommitted: no git identity |
| S1a | done | wave 1, 894 tests green;  |
| S1b | done | wave 1, 894 tests green;  |
| M2 | done | wave 1, 894 tests green; Gemini/o3-mini/gpt-image prices UNVERIFIED |
| D1 | done | wave 1, 894 tests green;  |
| A1 | done | wave 1, 894 tests green; GUI smoke not run; DEFAULT_API_BASE_URL assumes /api prefix |
| S1c | done | wave 2, 1034 tests green |
| S1d | done | wave 2, 1034 tests green |
| S1e | done | wave 2, 1034 tests green |
| S1f | done | wave 2, 1034 tests green |
| D3 | done | wave 2, 1034 tests green |
| M3 | done | wave 2, 1034 tests green |
| A4 | done | wave 2, 1034 tests green |
| X1 | done | wave 3, Task 3 skipped (reused auth0-jwks.js) |
| D4 | done | wave 3, 1220 tests green; pg suites skipped (Docker down) |
| D5 | done | wave 3, repo module only; Task 6 (retire snapshot.js) deferred until server/ deleted (S1g) |
| D8 | done | wave 3, 1220 tests green; pg suites skipped (Docker down) |
| A3 | done | wave 3, 1220 tests green; pg suites skipped (Docker down) |
| D7 | done | waves 4-5, 1521 tests green serially with real Postgres |
| D9 | done | waves 4-5, 1521 tests green serially with real Postgres |
| D6 | done | waves 4-5, 1521 tests green serially with real Postgres |
| D10 | done | waves 4-5, 1521 tests green serially with real Postgres |
| E1 | done | waves 4-5, 1521 tests green serially with real Postgres |
| S1g | done | waves 4-5, 1521 tests green serially with real Postgres |
| D11 | done | waves 4-5, 1521 tests green serially with real Postgres |
| I1 | done | waves 4-5, 1521 tests green serially with real Postgres |
| E2 | done | waves 4-5, 1521 tests green serially with real Postgres |
| E3 | done | waves 4-5, 1521 tests green serially with real Postgres |
| A5 | done | waves 4-5, 1521 tests green serially with real Postgres |
| W1 | done | waves 4-5, 1521 tests green serially with real Postgres |
| A6 | done | wave 6 |
| P1 | done | waves 4-5, 1521 tests green serially with real Postgres |

## Final verification (Step 4 of recursive-agentic-synthesis)

After all plans are done and stitched: run the hosted server in Docker, load `/web`, log in via
Auth0, top up through Stripe test mode, run a pipeline with real adapters on a stub budget, confirm
wallet debit and tenant isolation with two accounts, install the signed desktop build, and check
auto-update against the feed. Compare against ADR-0002. Each mismatch gets a targeted re-plan.
