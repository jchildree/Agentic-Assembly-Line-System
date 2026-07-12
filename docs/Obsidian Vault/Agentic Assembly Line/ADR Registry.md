# ADR Index

All Architectural Decision Records for the Agentic Assembly Line project.

**Canonical index:** this file (`ADR Registry.md`), per ADR-013
**Owner / ratification authority:** Joseph Childree

## Accepted ADRs

- [[ADR-001 Multi-Provider Agent Federation]] -- orchestration, adapters, provider assignment (ACCEPTED 2026-05-28; secret-scan precondition pending, see Mitigations Pending)
- [[ADR-001A Input AI Provider Selection]] -- Gemini, terminal loop, native search, session compression (ACCEPTED 2026-05-31)
- [[ADR-002 Vault ACL Architecture]] -- single vault, folder zones, ACL hook (ACCEPTED 2026-05-31)
- [[ADR-003 Handover Protocol]] -- YAML envelope schema, validation pipeline (ACCEPTED 2026-05-31)
- [[ADR-004 Phase Registry Governance]] -- phase lifecycle, one-FOCUS invariant (ACCEPTED 2026-05-30)
- [[ADR-005 Caveman Compression Policy per Agent]] -- compression tiers per LLM agent, override conditions, token logging (ACCEPTED 2026-05-31)
- [[ADR-006 UAT Mode Policy]] -- manual default, automation eligibility allowlist, FAIL loop, soft retry cap, delegation (ACCEPTED 2026-05-31)
- [[ADR-007 Web Search Policy]] -- permitted agents, 4-tier source system, web_sources envelope field, BLOCKED on no qualifying result (ACCEPTED 2026-05-31)
- [[ADR-008 Language Scope Discipline]] -- permitted_languages ceiling, BLOCKED handover on out-of-scope, three enforcement layers (ACCEPTED 2026-05-31)
- [[ADR-009 Sorter Memory Routing]] -- deterministic routing script, LLM fallback, global vs project enforcement (ACCEPTED 2026-05-30)
- [[ADR-010 Demand-Driven Build Scaffolding]] -- Lazy Scaffolding pattern, no upfront stubs (ACCEPTED 2026-05-30)
- [[ADR-011 QA Event-Driven Monitoring]] -- event-driven QA invocation, Staging List, Checkpoint (ACCEPTED 2026-05-30)
- [[ADR-012 Unified Cross-Provider Cost Report]] -- adapter costEstimate shape, per-run aggregation, USD canonical (ACCEPTED 2026-05-31)
- [[ADR-013 ADR Canonical Location and Index]] -- vault-canonical ADR home, ADR Registry as index, docs/ copies retired (ACCEPTED 2026-05-30)
- [[ADR-014 Self-Contained Single-Process Deployment]] -- single Node.js process, no adapter servers, one entry point (ACCEPTED 2026-06-01)
- [[ADR-015 Build Completion Report Schema]] -- cross-agent HTML report contract between Build AI and QA AI (ACCEPTED 2026-06-01)
- [[ADR-016 Run Snapshot and Resume Policy]] -- run snapshot schema, resume via --resume flag, non-resumable conditions (ACCEPTED 2026-06-01)
- [[ADR-017 Audit Log Schema and Retention]] -- credential-use.jsonl schema, agent read prohibition, 90-day retention (ACCEPTED 2026-06-01)
- [[ADR-018 Adapter SDK Version Pinning Contract]] -- exact version pins, three-gate upgrade process (ACCEPTED 2026-06-01)
- [[ADR-021 Tenant Isolation Model]] -- row-level + namespace isolation, structural tenant_id filter, fails closed (ACCEPTED 2026-06-18)
- [[ADR-022 Metered Reseller Billing and Wallet Architecture]] -- hybrid sub + prepaid wallet + 3 Stripe flows, webhook-sourced credit, sell runs not tokens (ACCEPTED 2026-06-18)
- [[ADR-023 Provider Key Custody and Gateway Indirection]] -- GCP Secret Manager, per-tenant LiteLLM virtual keys, 3 spend ceilings, JWT-only desktop (ACCEPTED 2026-06-18)
- [[ADR-024 Gateway Adapter Drops secretClient Parameter]] -- secretClient removed from createGatewayAdapter; GCP Secret Manager is container-level, never application-level (ACCEPTED 2026-06-28)
- [[ADR-025 LiteLLM Client Is Fetch-Only]] -- fetch-only for both admin and chat APIs; OpenAI SDK rejected to avoid version coupling in the gateway seam (ACCEPTED 2026-06-28)

## Active ADRs (PROPOSED)

- [[ADR-026 Console Recovery State Binding]] -- App.jsx lifted state is the authoritative console store, viewmodel pure functions as selector layer, no Zustand, props-only data flow (PROPOSED 2026-07-11)

## Draft ADRs (not yet ratified)

| ID | Title | Phase Gate |
|----|-------|-----------|

## Rules

- All ADRs live in `docs/Obsidian Vault/Agentic Assembly Line/` (vault-canonical, ADR-013). Filename: `ADR-### Title.md`.
- Status values: `PROPOSED`, `ACCEPTED`, `DEPRECATED`. Nothing else.
- Every ADR ratification PR must also update the Impact Matrix.
- PROPOSED to ACCEPTED requires Owner sign-off via CODEOWNERS.
- Agents may propose; only the Owner accepts.

---

## Related Notes

- [[AAL Project Overview]]
- [[AAL Phase Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-010 Demand-Driven Build Scaffolding]]
- [[ADR-011 QA Event-Driven Monitoring]]
