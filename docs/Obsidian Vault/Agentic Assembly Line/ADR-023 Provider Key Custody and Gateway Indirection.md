# ADR-023 Provider Key Custody and Gateway Indirection

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-023
**Status:** ACCEPTED
**Ratified:** 2026-06-18 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-18
**Authors:** Joseph Childree
**Affected Layers:** Security - Adapters - Orchestration
**Phase Gate:** Phase 10 (Commercial Platform) -- gating

---

## Context

Phase 10 lets paying strangers run AAL, which consumes Claude, Google, and OpenAI tokens. Because no provider mints per-user paid keys (see ADR-022), the operator holds one org account per provider. Those three real keys are the crown jewels: a leak lets an attacker bill unlimited spend to the operator's accounts.

A naive desktop design ("make it feel like Claude Code, which talks directly to the provider with a local key") would ship a real provider key to the client -- exactly the leak this ADR prevents. The Claude-Code experience must be copied at the UX level, not the wiring level.

---

## Decision

Real provider keys live in a secret manager and are reachable only by the gateway process. Users hold a short-lived JWT; the gateway maps it to a per-tenant virtual key and swaps in the real key server-side.

### Custody
- Real Claude/Google/OpenAI keys are stored in **GCP Secret Manager** (selected to match existing Google integration). They are never in `.env`, never in the DB, never in client code, never in logs.
- Only the self-hosted LiteLLM gateway process reads them at runtime via workload identity -- no static on-disk copy.

### Indirection (virtual keys)
- LiteLLM mints a **per-tenant virtual key**. The user's JWT (with `tenant_id`, ADR-021) -> backend selects that tenant's virtual key -> LiteLLM substitutes the real provider key server-side. The real key never crosses the gateway boundary.
- A compromised user account can spend only up to that virtual key's budget and the enforced wallet balance -- never against the raw provider account.

### Spend ceilings (defense in depth)
Three independent ceilings; a cost bomb must defeat all three:
1. Per-run cost cap (user-entered, ADR-022).
2. Per-tenant daily spend ceiling (operator-set).
3. Per-virtual-key gateway budget (LiteLLM, set to wallet balance + a tight buffer, re-synced on top-up).
The gateway budget is the backstop the operator does not control with application logic: even if wallet draining has a bug, LiteLLM refuses spend past the key budget.

### Rotation and revocation
- Real keys rotate in GCP Secret Manager with zero client impact (users hold virtual keys; the gateway picks up the new real key).
- Virtual keys are revocable per tenant on abuse/compromise without touching other tenants.

### Desktop boundary
The Electron desktop delivers a Claude-Code-style interactive agent UX, but its model endpoint is the operator's LiteLLM gateway URL (OpenAI-compatible), authed by the short-lived user JWT held in the OS keychain. The desktop holds NO virtual key and NO real key; all provider calls remain server-side.

### Log hygiene
LiteLLM and the operator proxy must scrub Authorization headers and key values from request/response logs. A key shipped to a third-party log service is a breach.

---

## Why Virtual-Key Indirection

The same indirection yields three security wins from one choice: small blast radius (compromise reaches a virtual key, not the org account), painless rotation (rotate the real key behind the gateway, no client change), and enforceable multi-tenancy (the JWT selects the tenant's virtual key). The two independent spend ceilings (wallet ledger plus gateway key budget) mean no single bug bills the real account.

---

## Why GCP Secret Manager

Matches the existing Google integration and provides workload-identity access so the gateway reads secrets without a static credential on disk. Equivalent managers (AWS Secrets Manager, HashiCorp Vault, Doppler) would serve; GCP is chosen to avoid adding a new cloud dependency.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Real keys never reach any client; leak surface minimized | All provider calls must route server-side through the gateway (no direct client calls) |
| Rotation is zero-impact for users | Gateway becomes a critical, always-on dependency |
| Per-tenant revocation without collateral | Per-tenant virtual key lifecycle must be managed |
| Two independent spend ceilings cap blast radius | Requires correct LiteLLM budget configuration per key |
| Desktop gets Claude-Code UX with no key custody risk | Desktop cannot operate offline against providers |

---

## Migration

1. Provision GCP Secret Manager; load real keys via workload identity into the LiteLLM gateway.
2. Implement per-tenant virtual key minting; map JWT -> virtual key server-side.
3. Configure per-key budget + RPM/TPM caps; enable log scrubbing.
4. Point the desktop client at the gateway endpoint with JWT-only auth (refresh token in OS keychain).
5. Add tests proving the virtual key never returns the real key and spend past the key budget is refused at the gateway.

---

## Related Notes

- [[ADR-021 Tenant Isolation Model]]
- [[ADR-022 Metered Reseller Billing and Wallet Architecture]]
- [[ADR-017 Audit Log Schema and Retention]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[AAL Phase Registry]]
