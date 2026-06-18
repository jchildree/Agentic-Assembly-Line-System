# ADR-021 Tenant Isolation Model

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-021
**Status:** ACCEPTED
**Ratified:** 2026-06-18 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-18
**Authors:** Joseph Childree
**Affected Layers:** Data Access - Memory - Security
**Phase Gate:** Phase 10 (Commercial Platform) -- gating

---

## Context

Phase 10 turns AAL from a single-operator tool into a multi-tenant paid product: strangers sign up and run the assembly line concurrently. Today the system is effectively single-tenant -- one shared vault (ADR-002 Vault ACL), one shared memory substrate (Phase 02), and run/artifact/ledger records with no notion of an owning account.

In a multi-tenant product, the dominant security failure is cross-tenant read: tenant A reading tenant B's specs, artifacts, wallet, or token data. This is an IDOR-class bug (Insecure Direct Object Reference) and is almost always caused by a single query that forgot its tenant filter. Defending it with developer discipline ("remember to add `WHERE tenant_id`") fails the first time someone forgets.

Two alternatives were considered and rejected for Phase 10:
- **Per-tenant isolated stores** (separate DB schema + vault dir per tenant): stronger blast radius, but multiplies fixed infra cost per tenant, which raises the subscription price floor (see ADR-022) and undercuts the scaling economics.
- **Container/VM per tenant:** maximum isolation, enterprise-only cost. Breaks the low-price, shared-infra scaling model Phase 10 depends on.

---

## Decision

AAL adopts **row-level + namespace isolation on shared infrastructure**, with tenant scoping enforced **structurally**, not by convention.

1. Every wallet, ledger, run, and artifact record carries a mandatory `tenant_id` column/key.
2. Every vault path is namespaced by tenant: `vault/<tenant_id>/...`. `tenant_id` is a filesystem-safe slug (UUID or kebab slug, no spaces) so the gateway, handover producer, and ADR-013 tooling do not choke on path quoting.
3. All data access goes through a single data-access layer that injects `WHERE tenant_id = ?` from the verified JWT `tenant_id` claim (ADR-022/Phase 10 auth). No call site can issue an unscoped query; the layer reads the tenant from the verified token, never from a client-supplied parameter.
4. A query that arrives without a resolved tenant scope fails closed (returns nothing / throws), never open.

This extends ADR-002's ACL model rather than replacing it: the ACL hook stays for zone permissions; tenant scoping is the new outer envelope around every vault and DB access.

---

## Why Structural Over Disciplinary

The tenant filter must be impossible to omit, not merely expected. A repository/data-access layer that injects the filter from the verified token means a developer physically cannot write an unscoped query against tenant data. The verified-token source closes the forgery hole: a client cannot pass another tenant's id, because the id comes from the signed JWT, not the request body.

This makes auth and isolation the same mechanism -- the JWT `tenant_id` claim is both the identity assertion and the data-scoping key.

---

## Why Shared Infra Over Per-Tenant Stores

Per-tenant margin is best when fixed infrastructure is shared across tenants. Isolating stores per tenant multiplies `infra_cost_per_active_user`, which (per ADR-022's sub-price floor formula) forces a higher subscription price and kills price competitiveness at scale. Row-level isolation gives the cheapest fixed-cost-per-tenant -- acceptable precisely because the structural filter keeps it safe.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Cheapest fixed-cost-per-tenant; best margin at scale | One data-access layer becomes a critical correctness chokepoint |
| Cross-tenant read structurally prevented (fails closed) | A bug in the access layer affects all tenants at once |
| Auth and isolation unified via the JWT tenant claim | Existing run/artifact/ledger access must be migrated behind the layer |
| Builds on ADR-002, no parallel permission model | Vault paths gain a tenant segment; some existing fixtures/tests need re-pathing |

---

## Migration

1. Add `tenant_id` to wallet/ledger/run/artifact schemas.
2. Introduce the tenant-scoped data-access layer; route all existing reads/writes through it.
3. Re-path vault writes under `vault/<tenant_id>/`.
4. Add tests proving an unscoped query fails closed and tenant A cannot read tenant B fixtures.

---

## Related Notes

- [[ADR-002 Vault ACL Architecture]]
- [[ADR-022 Metered Reseller Billing and Wallet Architecture]]
- [[ADR-023 Provider Key Custody and Gateway Indirection]]
- [[AAL Phase Registry]]
