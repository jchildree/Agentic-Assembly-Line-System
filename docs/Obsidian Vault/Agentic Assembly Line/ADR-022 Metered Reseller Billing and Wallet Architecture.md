# ADR-022 Metered Reseller Billing and Wallet Architecture

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-022
**Status:** ACCEPTED
**Ratified:** 2026-06-18 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-18
**Authors:** Joseph Childree
**Affected Layers:** Billing - Orchestration - Cost Ledger
**Phase Gate:** Phase 10 (Commercial Platform) -- gating

---

## Context

Phase 10 sells access to AAL runs to paying strangers. The original framing -- "each user gets their own Claude/Google/OpenAI key, and every $100 splits 15/35/50 to each AI" -- is not buildable as stated:

- No provider (Anthropic, Google, OpenAI) exposes an API to mint an end-user-scoped paid key on signup. The operator holds one org account per provider (see ADR-023).
- Providers are paid per token consumed, not a fixed percentage. There is no money flow that hands each AI a cut of $100.

The real model is a metered reseller: the operator collects user money, meters each user's real token spend, and pays provider invoices from pooled revenue. The 15/35/50 figure is an internal expected-mix forecast used for invoice reconciliation, not a payout.

---

## Decision

AAL adopts a **hybrid billing model** with three money flows, a single prepaid wallet per tenant, and webhook-sourced credit.

### Billing model (hybrid)
- **Flat subscription (tiered):** buys capability ceilings (concurrency, artifact retention, team seats, support SLA) plus a small included run quota. The subscription NEVER gates AI token spend.
- **Prepaid metered wallet:** funds actual AI consumption. Each run drains the wallet at real token cost times a margin multiplier.
- **On-demand top-up:** manual ("add $25") and auto-refill (balance below threshold).

### Unit of sale
The product unit is an **AAL run** (Input -> Build -> QA -> UAT), not raw token access. Users see runs, not tokens.

### Wallet semantics (single balance + attribution)
The wallet is one balance per tenant. Spend gates on **total balance only**. Each debit is tagged by provider for cost attribution. The 15/35/50 split is an expected-mix forecast validated fleet-wide against provider invoices -- it is NOT a set of siloed sub-wallets (siloing produces false "out of credit" when one provider bucket drains while others sit unused).

### Dynamic "runs remaining"
`runs_remaining = floor(wallet_balance / avg_run_cost)`, where `avg_run_cost` is the mean of the tenant's completed-run costs (seeded with a fleet default for new tenants) and self-corrects after each completed run. A top-up recomputes the estimate upward.

### Cost cap and overflow
Each run takes a user-entered cost cap. Before executing each phase, if `spend_so_far + next_phase_estimate > cap`, the run pauses at the phase boundary (never mid-phase) and checkpoints via the existing run-recovery + handover-producer machinery (ADR-016). The user resumes by topping up. At a $0.00 balance, a user may buy a single run by entering a cap (see auth-hold flow below).

### Stripe flows (three)
1. **Subscription** -> Stripe Subscriptions. A signature-verified webhook flips the tenant tier on paid / past_due / canceled.
2. **Top-up** -> PaymentIntent off a saved payment method; on verified webhook, write a `wallet_credit` ledger row.
3. **Pay-per-run-at-cap** -> manual-capture (auth-hold) PaymentIntent: authorize the cap, run, capture the actual cost, release the remainder.

### Billing integrity invariants
- The wallet is credited **only** on a signature-verified Stripe webhook -- never on a client-reported success (spoofable).
- Every credit/debit carries a Stripe idempotency key; a unique ledger constraint on that key blocks double-credit on webhook retries.
- **Prepaid-first:** money converts to tokens only after it clears, keeping chargeback exposure structurally low with full per-run usage evidence.

### Economic invariants
Two COGS buckets, two revenue levers, never cross-subsidized:
- Variable cost (AI tokens) is covered by wallet markup; fixed cost (servers, gateway host, DB, storage, bandwidth, Stripe fees) is covered by the flat subscription.
- **Sub-price floor:** `sub_price >= (monthly_infra_total / active_users) / target_margin`. Below the floor, each new user loses money.
- **Included-quota guard:** `sub_price - (included_runs x max_run_cost_cap x token_cost) - infra_per_user > 0` must hold even when every included run hits max cap.

### Ledger shape
Extends Phase 09 (Cost Ledger), does not replace it. Append-only, tenant-scoped (per ADR-021):
```
tenant_id | ts | kind(debit|credit) | provider | model | tokens_in | tokens_out |
provider_cost_usd | marked_up_price_usd | wallet_balance_after | run_id | stripe_ref | idem_key
```

---

## Why Single Balance Over Siloed Sub-Wallets

Per-user token costs are unpredictable, but the law of large numbers makes the aggregate provider mix stable. Gating each user on total balance avoids false "out of credit" states; tracking the split at the fleet level still gives clean invoice reconciliation. One mechanism serves both UX and accounting.

## Why Sell Runs Over Raw Token Access

Reselling raw token access competes on price with commodity gateways (thin margin, no moat). Selling runs leans on the Input -> Build -> QA -> UAT orchestrator -- the actual differentiator -- and, combined with run-recovery, enables "pause at cap, resume on reload," which raw-token resellers cannot offer cleanly.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Variable and fixed costs each covered by their own lever; no silent margin loss | Two-lever pricing is more complex to explain to users than a flat plan |
| Single balance avoids false out-of-credit UX | Per-provider attribution required on every debit for reconciliation |
| Webhook-sourced credit + idempotency prevents free-credit minting and double-credit | Requires robust Stripe webhook handling and signature verification |
| Prepaid-first keeps chargeback exposure low | Users must fund before consuming (higher signup friction than postpaid) |
| Cap pause/resume reuses ADR-016 machinery | Per-phase cost estimation must be accurate enough to place the pause correctly |

---

## Migration

1. Add wallet + tenant-scoped ledger (shape above) extending Phase 09.
2. Implement debit on metered spend (cost x margin) with per-provider attribution.
3. Implement `avg_run_cost` + dynamic runs-remaining.
4. Wire the three Stripe flows with webhook-as-source-of-truth + idempotency.
5. Add per-run cost cap with phase-boundary pause via run-recovery (ADR-016).

---

## Related Notes

- [[ADR-021 Tenant Isolation Model]]
- [[ADR-023 Provider Key Custody and Gateway Indirection]]
- [[ADR-012 Unified Cross-Provider Cost Report]]
- [[ADR-016 Run Snapshot and Resume Policy]]
- [[AAL Phase Registry]]
