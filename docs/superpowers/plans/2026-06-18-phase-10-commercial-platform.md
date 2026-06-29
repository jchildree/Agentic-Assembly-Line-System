# Phase 10 -- Commercial Platform (Subscription + Metered Reseller) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** DORMANT (gated on ADR-021, ADR-022, ADR-023 reaching ACCEPTED). Do not start engineering until all three are ratified.

**Goal:** Let strangers sign up, pay, and run the Agentic Assembly Line without ever holding a provider key. One interface takes the money; the backend meters real token spend per user, drains a prepaid wallet, and enforces cost caps so no user (or bug, or attacker) can bill the operator's real Claude/Google/OpenAI accounts beyond a hard ceiling.

---

## Corrected Premise (read first)

The original idea -- "each user gets their own API key generated for Claude, Google and OpenAI, and every $100 splits 15/35/50 to each AI" -- is not buildable as literally stated, and the design below replaces it:

- **No per-user provider keys.** Anthropic, Google, and OpenAI do not expose an API to mint an end-user-scoped paid key on signup. The operator holds ONE org account per provider. Users receive a token to the operator's gateway, never a real provider key.
- **The 15/35/50 split is not a payout.** Providers are paid per token consumed, not a fixed percentage. The split is an internal cost-budget envelope used for forecasting and invoice reconciliation, not a money transfer to each AI.
- **Real model:** a metered reseller. Stripe collects user money -> operator -> a self-hosted LiteLLM gateway meters each user's token spend against a prepaid wallet -> the operator pays provider invoices from pooled revenue. Margin = what the user pays minus actual metered token cost.

---

## Locked Decisions (from design grill, 2026-06-18)

| # | Decision | Choice |
|---|----------|--------|
| Q1 | Billing model | Hybrid: flat tiered subscription + prepaid metered wallet + on-demand top-up |
| Q2 | Wallet split semantics | Single balance + per-provider cost attribution (NOT siloed sub-wallets). 15/35/50 = expected-mix forecast, gate on total balance only |
| Q3 | Gateway | Self-hosted LiteLLM, custom wallet/Stripe/auth wrap |
| Q4 | Product unit | Sell AAL runs (not raw token access). Run = Input -> Build -> QA -> UAT |
| Q5 | "Runs remaining" | Dynamic estimate = floor(balance / avg_run_cost), avg_run_cost self-corrects from the user's completed-run history; reload recomputes upward |
| Q6 | Cap overflow | Checkpoint + resume; pause at phase boundary (reuse `run-recovery.js` + handover producer) |
| Q7 | Flat sub buys | Tiered limits/features (concurrency, retention, seats, SLA) + small included run quota; sub NEVER gates AI spend |
| Q8 | Isolation | Row-level + namespace on shared infra; structural `tenant_id` filter; new ADR (021) |
| Q9 | Surface | Web app for billing/onboarding; Electron desktop as authenticated pro client of the same backend |
| Q10 | Auth | OAuth social (Google primary) + email magic-link fallback (web); browser-redirect OAuth + refresh token in OS keychain (desktop); short-lived JWT carries `tenant_id` + sub-tier claims |
| Q11 | Provider key custody | GCP Secret Manager holds real keys; per-tenant LiteLLM virtual keys; gateway hard budget = wallet balance + tight buffer, re-synced on top-up; desktop holds JWT only |
| Q12 | Desktop UX | Claude-Code-style interactive agent experience, but model endpoint = operator gateway (OpenAI-compatible), authed by JWT -- never direct-to-provider, never a local key |
| Q13 | Stripe | Three flows: Subscriptions (recurring), PaymentIntent off saved method (top-up), manual-capture auth-hold PaymentIntent (pay-per-run-at-cap). Wallet credited ONLY by verified webhook |
| Q14 | Abuse/trial | Prepaid-first; small trial credit gated behind Google-verified signup + Stripe card validation; min top-up; Stripe Radar; three independent spend ceilings |

---

## Economic Invariants (the business must hold these)

Two COGS buckets, two revenue levers; never cross-subsidize:

```
VARIABLE cost = AI tokens (per run)         -> paid by WALLET markup  -> margin per run
FIXED   cost  = servers, LiteLLM host, DB,  -> paid by FLAT SUB       -> margin per user
                storage, bandwidth, Stripe fees
```

- **Sub price floor:** `sub_price >= (monthly_infra_total / active_users) / target_margin`. Below the floor, every new user loses money -> growth = bleeding. This is the number that makes servers scale WITH user growth.
- **Included-quota guard:** `sub_price - (included_runs x max_run_cost_cap x token_cost) - infra_per_user > 0` must hold even if every included run hits max cap.
- **Three independent spend ceilings** (a cost bomb must defeat all three):
  1. Per-run cost cap (user-entered).
  2. Per-tenant daily spend ceiling (operator-set).
  3. Per-virtual-key gateway budget (LiteLLM, = balance + tight buffer).
- **Wallet is credited ONLY on a signature-verified Stripe webhook**, never on a client "payment succeeded." Idempotency keys + a unique ledger constraint prevent double-credit on webhook retries.
- **Prepaid-first** = money converts to tokens only after it clears -> structurally low chargeback exposure, full usage evidence per dispute.

---

## Architecture Overview

```
            +-------------------+        +-------------------+
  Web app   |  Auth (OAuth +    |        |  Stripe           |
 (billing)  |  magic-link)      |        |  Subscriptions /  |
            |  issues JWT       |        |  PaymentIntent /  |
            |  {tenant_id,tier} |        |  auth-hold        |
            +---------+---------+        +---------+---------+
                      |  JWT                       |  webhooks (source of truth)
                      v                            v
            +-------------------------------------------------+
            |  Backend (tenant layer + wallet + run orch)     |
            |  - structural WHERE tenant_id = ? (row-level)   |
            |  - wallet ledger (credit/debit, attribution)    |
            |  - run lifecycle, cap check at phase boundary   |
            |  - reuses run-recovery.js + handover-producer   |
            +-----------------+-------------------------------+
                              | per-tenant virtual key
                              v
            +-------------------------------------------------+
            |  LiteLLM gateway (self-hosted)                  |
            |  - per-key budget + RPM/TPM caps                |
            |  - swaps virtual key -> REAL key server-side    |
            |  - spend logs feed the ledger                   |
            +-----------------+-------------------------------+
                              | real keys read at runtime
                              v
            +-------------------+   GCP Secret Manager (real Claude/Google/OpenAI keys)
            |  Claude / Google  |   - only gateway process reads, via workload identity
            |  / OpenAI         |   - never in .env, DB, client, or logs
            +-------------------+

  Desktop (Electron): Claude-Code-style UX, endpoint = gateway URL, JWT in OS keychain.
                      Holds NO virtual key, NO real key. All provider calls server-side.
```

---

## Wallet Ledger Shape

One append-only ledger, every row tenant-scoped:

```
tenant_id | ts | kind        | provider | model | tokens_in | tokens_out |
          |    | (debit/     |          |       |           |            |
          |    |  credit)    |          |       |           |            |
provider_cost_usd | marked_up_price_usd | wallet_balance_after | run_id | stripe_ref | idem_key
```

- `provider_cost_usd` = what the provider charges the operator (from `config/pricing.js`).
- `marked_up_price_usd` = what drains the wallet (cost x margin multiplier).
- Sum by provider -> reconcile against provider invoices (this is where 15/35/50 is validated, fleet-wide).
- Sum by user -> burn rate + `avg_run_cost` for the dynamic runs-remaining estimate.
- `credit` rows carry `stripe_ref` + `idem_key`; unique constraint on `idem_key` blocks double-credit.

This extends Phase 09 (Cost Ledger), it does not replace it.

---

## Web Surface Layout (approved)

```
+---------------------------------------------------+
| AAL          Wallet: $42.18  ~9 runs   [Top up]  |  always-visible balance + dynamic runs
+----------+----------------------------------------+
| New Run  |  RUN: "build me X"      cap $[ 5.00 ]  |  cost cap entry per run
| History  |  [============>------] QA phase 3/4    |  live phase progress (Input/Build/QA/UAT)
| Wallet   |  spend so far: $3.10  est left: $1.90  |  live cap burn-down
| Account  |  artifacts: handover.md, build.zip      |
| Billing  |  [Resume] (shown when paused at cap)    |  resume after cap-hit pause
+----------+----------------------------------------+
```

Sidebar: New Run / History / Wallet / Account / Billing. Top bar: live balance + dynamic runs-remaining + Top up. Run view: cap entry, live 4-phase bar, burn-down, artifacts, Resume on cap-pause.

---

## Gating ADRs (write + ratify BEFORE engineering)

- **ADR-021 -- Tenant Isolation Model.** Row-level + namespace on shared infra. Mandatory `tenant_id` on every wallet/ledger/run/artifact row and every vault path (`vault/<tenant_id>/...`, filesystem-safe slug, no spaces). Enforced at a single data-access layer that injects `WHERE tenant_id = ?` so no query can omit it. Builds on ADR-002 (Vault ACL). Gate-blocker: cross-tenant read is the #1 SaaS breach.
- **ADR-022 -- Metered Reseller Billing & Wallet Architecture.** Hybrid sub + prepaid wallet + top-up + pay-per-run-at-cap. Single-balance + per-provider attribution. Three Stripe flows. Webhook-as-source-of-truth + idempotency. Economic invariants above.
- **ADR-023 -- Provider Key Custody & Gateway Indirection.** GCP Secret Manager for real keys; per-tenant LiteLLM virtual keys; two independent spend ceilings at gateway + wallet; key rotation without client impact; log scrubbing of Authorization headers/key values.

Per ADR-004, the Impact Matrix entry for each is incomplete until this phase row is updated alongside ratification.

---

## Implementation Tasks (high level -- expand per task when UNBLOCKED)

> Detailed TDD steps to be written per task once ADR-021/022/023 are ACCEPTED. Ordering reflects dependency.

## Task 1: Tenant data-access layer (ADR-021)
- [x] Fail-closed tenant context primitive: `orchestrator/tenant-scope.js` (`createTenantContext`, `scopedPath`, `TenantScopeError`). 11/11 tests. Commit 64833ea.
- [x] Tenant-scoped ledger wrapper: `orchestrator/tenant-ledger.js` (namespaced runs dir + `tenant_id` stamping + defense-in-depth read filter; slug re-validated via single source of truth). 8/8 tests. Commits 4af880f, 46d4823.
- [~] Migrate existing run/artifact/ledger access + vault-path namespacing into `hooks/vault-acl.js`: DEFERRED to Task 6 (auth). Rationale: the tenant source is the verified JWT `tenant_id` claim, which does not exist until the auth layer lands; wiring vault-acl now would require a throwaway stub and would churn ~150 existing ACL tests prematurely. Bundle the vault-acl outer-segment migration with Task 6 so it cuts over against the real tenant source in one pass.
- [x] Test: missing/invalid tenant fails closed (throws), and tenant A cannot read tenant B rows (cross-tenant isolation) -- covered for the ledger layer.

## Task 2: LiteLLM gateway + GCP Secret Manager (ADR-023)
> Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task2-gateway-seam.md` (in-repo `adapters/gateway.js` seam; LiteLLM host + GCP external).
- [ ] Self-host LiteLLM; load real provider keys from GCP Secret Manager via workload identity (never `.env`/DB/logs). EXTERNAL infra -- the in-repo `adapters/gateway.js` seam takes an injected LiteLLM client + secret client so this wires at app composition.
- [x] Per-tenant virtual key minting; map tenant -> virtual key server-side: `adapters/gateway.js` `mintVirtualKey(tenantContext, {budgetUsd})` (tenant re-validated via createTenantContext; returns ONLY the virtual key). Commit 6997eb0.
- [x] Per-key budget resync + log scrubbing: `resyncBudget` (balance + buffer -> gateway key, ADR-023 second ceiling) + pure `scrubSecrets` (Bearer/sk-/AIza/api_key= redaction). Commits 4cc8913, 6413218, 3ef638a. RPM/TPM caps are a LiteLLM-host config (external).
- [x] Test: virtual key never returns the real key (asserted; `secret.access` never called on mint/chat; caller-supplied `apiKey` stripped so it cannot leak outbound); gateway budget refusal propagates. 12 tests. Commits 10fb3c0, 3ef638a. Live "spend past key budget refused" is a LiteLLM-host integration test (external).
- Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task2-gateway-seam.md`.

## Task 3: Wallet + ledger (ADR-022)
- [x] Append-only tenant-scoped ledger (unified credit/debit rows): provided by `orchestrator/tenant-ledger.js` (Task 1); extends Phase 09 cost ledger.
- [x] Debit on metered spend (cost x margin) + idempotent credit + derived balance: `orchestrator/wallet.js` (`creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance`). 11 tests. Commit 9172551.
- [x] `avg_run_cost` (mean of per-run debit sums, fleet-default seed) + dynamic `runsRemaining`: `orchestrator/runs-estimator.js`. 10 tests. Commit a8cc12b.
- [x] Tests: balance gates on total only (`hasSufficientBalance`); runs-remaining recomputes from ledger history + on credit (derived, not stored). Cross-tenant isolation covered.
- Note: per-provider attribution is recorded on each debit row (`provider` field); fleet-wide reconciliation reporting (sum by provider vs invoices) is a downstream dashboard concern, not part of this task.

## Task 4: Stripe integration (ADR-022)
- [x] Adapter seam over an INJECTED Stripe client: `adapters/stripe.js` (`startSubscription`, `createTopUp`, `authorizeRun` auth-hold, `captureRun`, `verifyWebhook`). USD->cents centralized; idempotency keys passed through; signature errors propagate. 14 tests. Commit 58b2288.
- [x] Webhook handler (billing-integrity core): `orchestrator/stripe-webhook.js` -- credits wallet on topup (idemKey = Stripe EVENT id), flips tier on customer.subscription.*, fail-closed on unresolved tenant. 11 tests. Commit 8de17af (+ clarifying comment).
- [x] Subscriptions / top-up PaymentIntent / manual-capture auth-hold flows: all shaped in the adapter seam.
- [x] Wallet credited ONLY via the verified-webhook path; idempotency via event-id keyed `creditWallet` (replay credits once -- verified end-to-end against the real wallet).
- [x] Test: a replayed webhook event credits once; non-topup / unknown events credit nothing; unresolved tenant throws (fail closed).
- Deferred to app composition (out of unit scope): wiring the REAL `stripe` SDK instance + HTTP endpoint that calls `verifyWebhook` then `handleStripeEvent`; auto-refill trigger (a balance-threshold policy on top of `createTopUp`).

## Task 5: Run lifecycle with cost cap (Q4, Q6)
- [x] Pure cap-decision logic: `orchestrator/cap-guard.js` (`phaseCostEstimate` history/seed estimate; `evaluateCapBoundary` -> proceed/pause verdict with projected/remaining/shortfall, equal-at-cap proceeds, float-safe). 16 tests. Commit f85d05d (+ zero-seed boundary test).
- [x] Wire `evaluateCapBoundary` into the live run loop (`orchestrator/index.js`): a predictive pre-phase check using `agentSettings[agentId].costCap` as the per-phase estimate; on a pause verdict it stops at the boundary BEFORE the phase spends, with a new `cap_would_exceed` outcome. Additive + backward-compatible (off when no per-phase estimate configured). Integration-reviewed; full suite green.
- [x] Persist pause state + resume on top-up: reuses the existing snapshot/`saveFailure`/`resumeRun` path (no allowlist on reason), so `cap_would_exceed` resumes identically to `cap_breach` -- pauses at the RUNNING state, resume re-runs that phase.
- [x] Per-tenant daily spend ceiling (third backstop): `orchestrator/daily-ceiling.js` (`spentToday` UTC-day debit sum from the tenant ledger + `evaluateDailyCeiling` pure decision; deterministic injected `nowIso`). 11 tests, reviewed. Commit 685295a. Run-loop wiring deferred to the tenant-aware integration (Task 6), since `executeRun` is not tenant-scoped until auth lands.
- [x] Test (pure layer): exceed-cap -> pause verdict; within/at-cap -> proceed; estimate from history vs fleet seed. End-to-end run pause/resume test belongs to the integration step.

## Task 6: Auth (Q8/Q10)
- [x] Token-authentication seam: `orchestrator/auth.js` (`createTokenAuthenticator(verifyFn)` -> `authenticate(token)` -> `{tenantContext, tier, claims}`). Injected verify fn (no crypto, no JWT dep here); fail-closed -- verify failure propagates, missing/forged tenant_id rejected via `createTenantContext`. 13 tests, reviewed. Commit 82e4af3.
- [ ] OAuth social (Google) + email magic-link (web); browser-redirect OAuth + refresh token in OS keychain (desktop). EXTERNAL integration (providers + HTTP server + desktop keychain) -- out of in-repo TDD scope; wires the real verify fn (jsonwebtoken/jose) into the seam at app composition.
- [x] Make `executeRun` tenant-aware: thread `tenantContext`/`walletConfig`/`now` from `authenticate` into the run loop (additive, null = legacy). Commit babe940. Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task6-tenant-integration.md`.
- [x] Per-phase wallet debit in the run loop: `wallet.debitWallet` after each phase records cost (providerCost x margin), gated on tenantContext + marginMultiplier >= 1. Commits 900b30e, 8f72986.
- [x] (Carried from Task 5) Wire `daily-ceiling` (spentToday + evaluateDailyCeiling) into the run loop as a pre-phase pause mirroring the predictive cap; new `daily_ceiling_exceeded` outcome reuses the cap pause/resume path. Commit 914d826. C10-05 (three independent ceilings) now exercised end-to-end.
- [x] (Carried from Task 1) Migrate `hooks/vault-acl.js` to tenant-namespaced paths via `tenant-scope.scopedPath`: tenant is the outer segment ahead of the project slug, validated by rebuild-and-compare. Kept the legacy single-segment branch (back-compat; hook-caller migration is app composition, still open) and ADDED tenant-layout tests rather than churning the legacy suite. Hardened: trusted scopedPath re-derived from `tenant_id`, and scopedPath now rejects `.` as well as `..`. Commits 38102a0, 8651843. C10-02 (cross-tenant write blocked) enforced structurally.

## Task 7: Web surface (Q9 layout)
> Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task7-web-surface.md` (in-repo API client + view-model TDD; React wiring manual-verify; Stripe Checkout + endpoints external).
- [x] In-repo testable core: backend API client `app/src/api/backendClient.js` (injected fetch, JWT bearer, fails closed on a non-string token; getWallet/startRun/getRun/resumeRun/listHistory/createTopUp) + pure view-model `app/src/viewmodel/dashboard.js` (formatBalance / dynamic runsRemaining per Q5 / 4-phase phaseBar / burn-down). 11 tests. Commits 9e2cfcc, d841224.
- [x] React dashboard wiring: `app/src/WalletDashboard.jsx` consumes the client + view-model and renders the always-visible balance + dynamic runs + Top up, a New Run cap entry, a live 4-phase bar, burn-down, Resume on cap-pause, and artifacts. Mounted via a `Wallet` panel toggle in `App.jsx`. Backed by an in-process MOCK backend (`app/src/api/mockBackend.js`, injected fetch -- advances one phase per poll, cap-pauses, resumes, tops up) so the manual-verify checklist is runnable without a server; driven end-to-end through the real client in 4 tests. Vite build verified. Commit 0bd2cb8. Also converted the app/src view-model/api modules CJS -> ESM (browser build crashes on module.exports). MANUAL-VERIFY: `npm run app:dev`, open the Wallet panel. Real backend HTTP endpoints + Stripe Checkout redirect remain external (swap the mock fetch for the real one at composition).

## Task 8: Desktop client (Q9/Q12)
> Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task8-desktop-client.md` (in-repo keychain + gateway client + IPC token contract TDD; OAuth/keytar/packaging external).
- [x] OpenAI-compatible gateway client authed by JWT: `app/src/api/gatewayClient.js` (`chat` -> POST `{gatewayUrl}/v1/chat/completions`, Bearer JWT, fails closed on a non-string token, throws on non-ok). Commit a9b3f81. The Electron Claude-Code-style UX wiring around it is manual-verify / app composition.
- [x] No provider key, no virtual key on the machine; all provider calls server-side: gateway client holds only the JWT (no key parameter exists); refresh token is OS-keychain-custodied main-process-only (`app/electron/keychain.js`, commit 67da44b); renderer receives JWT+expiry only via `app/electron/tokenIpc.js` `shapeRendererToken` (commit 1951622). OAuth browser-redirect, real keytar native, and Electron packaging are external/app composition. C10-08 invariants enforced structurally + tested.

## Task 9: Abuse + trial controls (Q11/Q14)
> Sub-plan: `docs/superpowers/plans/2026-06-18-phase-10-task9-abuse-trial.md` (in-repo pure modules: min-topup, trial-credit anti-Sybil, tier-limits; Stripe Radar + fingerprinting external; daily-ceiling already shipped).
- [x] Trial credit gated behind Google-verified signup + Stripe card validation: `orchestrator/trial-credit.js` (`evaluateTrialEligibility` fail-closed on `googleVerified`/`cardValidated` === true + no prior trial). The booleans arrive from auth claims / Stripe SetupIntent (external). Commit 243c327.
- [x] Minimum top-up (`orchestrator/min-topup.js`, commit 2aa7303); per-tier session/device limits (`orchestrator/tier-limits.js`, commit 903448f); per-tenant daily ceiling (already shipped, `orchestrator/daily-ceiling.js`). Stripe Radar is external config.
- [x] Test: a Sybil cannot farm trial credit -- `grantTrialCredit` uses idemKey `trial:<tenantId>`, so a replayed grant credits zero (proven end-to-end against the real wallet). One trial per tenant_id; preventing cheap tenant_id creation is auth/signup-friction's job (ADR-022 threat model), out of this module.

---

## Success Criteria (Phase 10 FOCUS -> COMPLETE)

| Criterion | Description | Pass / Open |
|-----------|-------------|-------------|
| C10-01 | No real provider key reachable from any client; gateway-only custody | open |
| C10-02 | Cross-tenant read impossible (structural filter; fails closed) | open |
| C10-03 | Wallet credited only via verified Stripe webhook; no double-credit on replay | open |
| C10-04 | Run pauses at phase boundary on cap-hit and resumes after top-up | open |
| C10-05 | Three spend ceilings independently enforced (run cap, daily, gateway key) | open |
| C10-06 | Sub price >= computed infra floor; included quota guard holds at worst case | open |
| C10-07 | Per-provider attribution reconciles against provider invoices | open |
| C10-08 | Desktop delivers Claude-Code UX with JWT-only auth, no local key | open |

## Open Items / Numbers To Set Before Launch

Resolved 2026-06-28 (grill session):

| Parameter | Value | Notes |
|-----------|-------|-------|
| Margin multiplier | 1.3x | Uniform across providers; per-provider config when usage data available |
| Subscription | $15/month, single tier | Floor: $60/month infra / 10 users / 0.6 margin = $10 floor. $15 clears it. |
| Included runs | 0 | Wallet-only; add included quota in v2 from real usage histogram |
| Default per-run cap | $5 | Half the daily ceiling; prompts user engagement with cost model |
| Minimum top-up | $10 | Keeps Stripe fixed fee ($0.30) below 6% of transaction |
| Trial credit | $3 | Covers one typical run at 1.3x; card validation is the real anti-Sybil gate |
| Daily spend ceiling | $10/day default | Operator backstop; per-tenant override upward |

Still open (business/infra, not blocking in-repo engineering):

- Self-hosted LiteLLM instance + GCP Secret Manager wiring (external infra).
- OAuth social/magic-link production auth flow (external providers).
- Real Stripe webhook endpoint + HTTP server (app composition).
- Electron packaging + real keytar native module (app composition).
- Subscription tier pricing review at 50+ active users (add second tier when demand is clear).
