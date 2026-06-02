# REQ-003 QA AI

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Phase Gate:** Phase 05
**Source:** Excalidraw 03, 03.1, 03.2

## Overview

QA AI is the third agent in the assembly line. It operates as a skeptical independent reviewer -- "the old curmudgeon" -- that evaluates both Input AI outputs and Build AI outputs against requirements. QA is event-driven (ADR-011): it is invoked only when a Report Event fires, reads the Staging List delta since its last Checkpoint, and releases control after acting. It does not interact with the user directly and uses a separate provider from Input and Build to preserve review independence (ADR-001).

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| QA Requirements Review | Reviews Input AI outputs for accuracy, completeness, and clarity. Generates TODOs while Input runs. |
| QA Build Review | Reviews Build output against requirements. Generates improvement and error reports for Build. |
| Phase Status Report | When QA has questions or update requests, subagent creates a Phase Status Report and routes it to Input AI. |
| UAT Script Review | Reviews UAT Test Scripts for completeness and requirement coverage before handover. |
| UAT Plan Creation | Creates the user execution plan based on test script content and project requirements. |
| UAT Method Determination | Determines automated vs manual UAT based on automation eligibility (ADR-006 allowlist) and tooling preference collected by Input AI. |
| UAT Handover | Generates QA Report artifact with execution plan and method decision; hands off to UAT Create. |

## Workflow

### 1. QA Ingest

Triggered by a Report Event (ADR-011). QA reads the Staging List delta from `pending-review.md` since the last Checkpoint.

| Step | Action |
|------|--------|
| Read Staging delta | Read `pending-review.md` from last Checkpoint marker |
| Review new items | Assess items against requirements and current build state |
| Checkpoint | Write new Checkpoint marker to `/vault/{project-slug}/memory/qa/` |
| Route | Determine next action based on item type |

### 2. QA Requirements Review

QA reviews Input AI outputs -- requirements docs, handover reports, and memory entries.

| Step | Action |
|------|--------|
| Load requirements | Read requirement artifacts and Input memory delta |
| Accuracy check | Verify requirement files are accurate, complete, and internally consistent |
| Clarity check | Flag ambiguous or underspecified requirements |
| TODO generation | Create internal QA TODO list for tracking |
| Decision | Questions found: trigger Phase Status Report (03.2). No issues: hold until Build Review. |

### 3. QA Build Review

QA reviews Build output against requirements. Triggered on Build Completion Report event.

| Step | Action |
|------|--------|
| Load build output | Read Build Completion Report and build memory delta |
| Requirements check | Verify all acceptance criteria from handover are met |
| Error check | Identify errors or regressions in the build |
| Improvement check | Identify non-blocking improvements |
| Scope decision | Minor improvements: include in report. Major issues: route back to Build. |
| Phase complete? | Confirm phase is complete before approving UAT handover |

**Decision:**

- Phase incomplete or major issues found: generate Build Report, RETURN to Build AI
- Phase complete, minor issues only: generate QA Report, proceed to UAT Handover (03.1)

### 4. Phase Status Report (03.2)

Triggered when QA has questions or update requests for Input AI.

| Step | Action |
|------|--------|
| Subagent review | Subagent reviews QA findings and current QA Report |
| Report creation | Subagent creates Phase Status Report |
| Input unlock | Subagent unlocks Input AI to update status |
| Clarity review | Review created Report and Input response for clarity |
| Question report | Create question report for Input AI |
| Memory update | Update QA memory with findings |
| Output | Write Phase Status Report to `/vault/{project-slug}/docs/`; SHA-pin in RETURNED handover to Input AI |

The Phase Status Report write fires a Report Event that may trigger another QA invocation (ADR-011).

### 5. UAT Handover (03.1)

Triggered when QA approves phase completion after Build Review.

| Step | Action |
|------|--------|
| QA approval | QA confirms phase is complete with acceptable quality |
| QA Report | Generate QA Report summarizing review findings and open non-blocking issues |
| Memory update | Finalize QA memory entries |
| Output | Write QA Report to `/vault/{project-slug}/docs/`; SHA-pin in handover envelope to UAT Create |

The QA Report write fires a Report Event. UAT Create is invoked by the orchestrator on receipt of the handover.

## Constraints

| Constraint | Rule |
|-----------|------|
| Independence | Uses a separate provider from Input AI and Build AI to preserve unbiased review (ADR-001) |
| Private memory | QA memory (`memory/qa/`) is not accessible to Input AI or Build AI (ADR-002) |
| Event-driven | Not persistent -- invoked only on Report Events; releases control after each invocation (ADR-011) |
| No user contact | QA does not interact with the user directly; all routing goes through Input AI |
| Minor vs major | Minor improvements included in report; major issues routed back to Build AI |
| Memory writes | All memory writes routed through Sorter (ADR-009) |
| Provider | Separate from Input and Build -- locked at Phase 05 kickoff (ADR-001) |

## Interfaces

### Inputs

| Input | Source | Format |
|-------|--------|--------|
| Staging List delta | `/vault/{project-slug}/memory/qa/pending-review.md` | Markdown (Sorter-maintained) |
| Build Completion Report | `/vault/{project-slug}/docs/` | HTML artifact |
| Requirement artifacts | `/vault/{project-slug}/docs/` | Markdown |
| Input AI response (to questions) | `/vault/{project-slug}/handover/` | ADR-003 envelope + Q&A artifact |

### Outputs

| Output | Destination | Format |
|--------|-------------|--------|
| Phase Status Report | `/vault/{project-slug}/docs/` | Markdown (artifact) |
| QA Report | `/vault/{project-slug}/docs/` | Markdown (artifact) |
| Handover to UAT Create | `/vault/{project-slug}/handover/` | ADR-003 envelope |
| RETURNED handover to Input AI | `/vault/{project-slug}/handover/` | ADR-003 envelope (RETURNED status) |
| QA Memory | `/vault/{project-slug}/memory/qa/` via Sorter | Markdown |
| Checkpoint | `/vault/{project-slug}/memory/qa/` | Markdown |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[REQ-001 Input AI]]
- [[REQ-002 Build AI]]
- [[REQ-004 UAT Create]]
- [[AAL Project Overview]]
