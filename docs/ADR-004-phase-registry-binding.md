# ADR-004: Phase Registry Binding and Governance

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-004
**Status:** PROPOSED
**Date:** 2026-05-25
**Authors:** Joseph Childree
**Affected Layers:** Governance, Orchestration, CI

---

## Context

AAL has seven phases, six transition rules, and one ironclad invariant: only one phase holds FOCUS at any time. With three agents on three providers all writing into one vault, the chance of two of them claiming work concurrently is real, not theoretical.

The `phase-status-skill` already defines the lexicon, transition rules, and conflict resolution protocol. This ADR binds AAL to that skill -- explicitly, in writing, with the registry location and authority pinned so no agent can quietly invent a new state value.

---

## Decision

**Primary Decision:** AAL adopts `phase-status-skill` as-shipped, with the canonical Phase Registry at `/docs/phase-status/INDEX.md` and the ADR -> Phase Impact Matrix at `/docs/phase-status/IMPACT-MATRIX.md`. The Owner is the sole authority for phase transitions.

| Aspect | Details |
|--------|---------|
| **Governing skill** | `phase-status-skill` v1.0 -- adopted without modification. |
| **Canonical registry** | `/docs/phase-status/INDEX.md`. Single source of truth. |
| **Impact matrix** | `/docs/phase-status/IMPACT-MATRIX.md`. Updated whenever an ADR is ratified. |
| **Status lexicon** | `DORMANT`, `UNBLOCKED`, `ACTIVE`, `FOCUS`, `COMPLETE`, `SUPERSEDED`. Nothing else. |
| **One-FOCUS invariant** | Enforced by CI. PR fails if registry has >1 phase in FOCUS. |
| **Transition authority** | Owner (Joseph Childree) ratifies all transitions. Agents may propose; only the Owner accepts. |
| **Triggering ADRs** | Each transition cites at least one ADR in `ACCEPTED` status. PROPOSED ADRs do not unblock phases. |

---

## Initial Phase Registry (Snapshot at Ratification)

| Phase | Title | Status | Gating ADRs | Source of Record |
|-------|-------|--------|-------------|------------------|
| 01 | Foundation and Governance | **FOCUS** | (none) | Plan v1.1 |
| 02 | Shared Memory Substrate (LLM Wiki) | DORMANT | ADR-001, ADR-002 | Plan v1.1 |
| 03 | Input AI | DORMANT | ADR-001, ADR-002, ADR-003, ADR-001A | Plan v1.1 |
| 04 | Build AI | DORMANT | ADR-003, ADR-005, ADR-008 | Plan v1.1 |
| 05 | QA AI | DORMANT | ADR-002, ADR-003 | Plan v1.1 |
| 06 | UAT Create | DORMANT | ADR-006 | Plan v1.1 |
| 07 | Integration, Hardening, and Ratification | DORMANT | All above | Plan v1.1 |

Phase 02 unblocks the moment ADR-001 and ADR-002 land in `ACCEPTED`. That is the immediate path off Phase 01 FOCUS.

---

## Governance Rules

### Who Can Do What

| Action | Authorized Actor |
|--------|-----------------|
| Propose a phase transition | Any agent (Input/Build/QA) or PM |
| Ratify a phase transition | **Owner only** |
| Update the Phase Registry table | PM, with Owner sign-off in the PR |
| Update the Impact Matrix | PM, gated by ADR ratification PR |
| Promote an ADR PROPOSED -> ACCEPTED | **Owner only** |
| Mark a phase SUPERSEDED | **Owner only**, requires ADR |

### One-FOCUS Enforcement

CI workflow `validate-phase-registry.yml` runs on every PR touching `/docs/phase-status/INDEX.md`:

```
- Parse the registry table.
- Count rows with Status = FOCUS.
- If count != 1: fail the PR with a pointer to phase-status-skill section 5.
- If count == 1: pass.
```

There is no override. A second FOCUS halts the assembly line.

### Transition Records

Every transition emits a record at `/docs/phase-status/PHASE-NN-STATUS-YYYY-MM-DD.md` using the template in `phase-status-skill` section 6. The record cites the triggering ADR(s) and the satisfied exit criteria. Records are append-only.

### Conflict Resolution

When the Project Plan, a Requirements doc, and an ADR disagree on phase status, precedence per `phase-status-skill` section 10:

1. Most recently `ACCEPTED` ADR.
2. Most recent Requirements version.
3. Project Plan.
4. Memory or inferred state -- **never** used as primary evidence.

Unresolved conflict means halt and ask the Owner. No agent guesses.

---

## ADR -> Phase Impact Matrix (Initial)

Lives at `/docs/phase-status/IMPACT-MATRIX.md`. Updated as part of every ADR ratification PR.

| ADR | Title | Phases Touched | Effect on Ratification |
|-----|-------|----------------|------------------------|
| ADR-001 | Multi-Provider Agent Federation | 02, 03, 04, 05 | Phase 02 -> UNBLOCKED (with ADR-002) |
| ADR-002 | Memory Architecture -- Single Vault with ACL Hook | 02, 03, 05 | Phase 02 -> UNBLOCKED (with ADR-001) |
| ADR-003 | Handover Protocol -- Provider-Neutral Markdown Envelope | 03, 04, 05 | Phase 03 gate cleared (with 001+002) |
| ADR-004 | Phase Registry Binding and Governance | All | Enables governance for every phase |
| ADR-005 | Caveman Compression Policy per Agent (DRAFT) | 04 | Phase 04 unblocks when ACCEPTED |
| ADR-006 | UAT Mode Policy (DRAFT) | 06 | Phase 06 unblocks when ACCEPTED |
| ADR-007 | Web Search Policy (DRAFT) | 03 | Phase 03 secondary gate |
| ADR-008 | Language Scope Discipline (DRAFT) | 04 | Phase 04 secondary gate |
| ADR-009 | Sorter Memory Routing | 02, 03, 04, 05 | Required before agents write to vault in any phase |
| ADR-010 | Demand-Driven Build Scaffolding | 04 | Governs artifact creation discipline in Build phase |
| ADR-011 | QA Event-Driven Monitoring | 05 | Governs QA invocation model in QA phase |
| ADR-001A | Input AI Provider Selection (PLANNED) | 03 | Phase 03 final gate |

---

## Reporting

When the Owner asks "what is the status," the response shape (per `phase-status-skill` section 8):

```
FOCUS:     Phase NN -- [title]. [one-line situation]
ACTIVE:    [list with last-touched date]
UNBLOCKED: [list, why each one could start]
DORMANT:   [list with the gate they wait on]
COMPLETE:  Phases NN, NN locked.
```

Snapshot <= 12 lines. Long form on request only.

---

## CI Wiring

Three workflows enforce this ADR:

1. **`validate-phase-registry.yml`** -- Runs on PRs touching `/docs/phase-status/INDEX.md`. Enforces lexicon and one-FOCUS invariant.
2. **`validate-adr-impact-matrix.yml`** -- Runs on PRs creating or changing ADR files in `/docs/adr/`. Fails the PR if the Impact Matrix is not updated in the same commit.
3. **`validate-adr-status-transitions.yml`** -- Runs on any ADR status change. Verifies the Owner is the committer for PROPOSED -> ACCEPTED transitions (via GitHub CODEOWNERS).

---

## Three-Law Readable-Code Compliance

- **Law 1:** Status values are full words from the lexicon -- no `IP`, `DONE`, `WIP` synonyms in any tooling.
- **Law 2:** Each CI workflow does one check. No workflow runs both schema validation and lexicon validation.
- **Law 3:** Comments in workflows explain *why* the check exists (e.g. "// One-FOCUS protects against split-brain assembly line state").

---

## Consequences

| Positive | Negative |
|----------|----------|
| Single source of truth for phase status | All transitions require Owner involvement -- adds round-trips |
| One-FOCUS invariant enforced mechanically, not by convention | CI failure on registry edit can block urgent fixes if mis-configured |
| Skill is already production-ready -- no governance to invent | Owner is single point of decision authority (also a strength) |
| ADR -> phase coupling is explicit and queryable | Impact Matrix maintenance is real ongoing work |
| Conflict resolution defined in writing | "Halt and ask" can stall progress until Owner is available |

---

## Implementation Notes

- This ADR is the trigger to create the actual `/docs/phase-status/INDEX.md` and `/docs/phase-status/IMPACT-MATRIX.md` files. Drafts shipped alongside this batch.
- CODEOWNERS file at `/.github/CODEOWNERS` pins the Owner to the registry path and the ADR folder.
- The Owner may delegate registry-update mechanics to the PM; ratification authority is non-delegable.

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation (defines the agents whose work is phased)
- **ADR-002:** Memory Architecture -- Single Vault with ACL Hook (substrate the phase records live alongside)
- **ADR-003:** Handover Protocol -- Provider-Neutral Markdown Envelope (whose `phase_id` field must match this registry)
- **ADR-009:** Sorter Memory Routing (routes writes across all phases; must be live before phase work begins)
- **ADR-010:** Demand-Driven Build Scaffolding (governs Build AI behavior in Phase 04)
- **ADR-011:** QA Event-Driven Monitoring (governs QA AI behavior in Phase 05)
- **Skill:** `phase-status-skill` v1.0 -- adopted in full

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
