# REQ-004 UAT Create

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Phase Gate:** Phase 06
**Source:** Excalidraw 03.1, 04

## Overview

UAT Create is a deterministic packaging process (not an LLM agent). It receives from QA AI: UAT Test Scripts, a user execution plan, and the determined delivery method. It adapts scripts to the chosen method, finalizes the UAT Package, and delivers it to the Owner.

Script Review, Plan Creation, and Method Determination are performed by QA AI before handover. UAT Create does not reason -- it transforms and delivers.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Script Update | Adapts test scripts to fit the delivery method determined by QA AI |
| Package Review | Reviews and finalizes the complete UAT Package |
| Delivery Summary | Generates Delivery Summary artifact |
| Package Delivery | Sends the UAT Package to the Owner |

## Workflow

### 1. UAT Ingest

Triggered by handover from QA AI after QA approves phase completion.

| Step | Action |
|------|--------|
| Ingest handover | Read and validate ADR-003 envelope from QA AI |
| Read artifacts | Load QA Report and UAT Test Scripts from `source_files` |
| Coverage check | Verify all requirements are represented in the test scripts |

### 2. Script Review

| Step | Action |
|------|--------|
| Requirements check | Cross-reference scripts against requirement artifacts |
| Gap identification | Identify untested requirements or missing coverage |
| Script validation | Confirm scripts are executable and unambiguous |

### 3. Plan Creation

| Step | Action |
|------|--------|
| Execution plan | Create a step-by-step user plan for running UAT |
| User query | Query user to confirm what needs to be tested and priorities |

### 4. Method Determination

| Step | Action |
|------|--------|
| Automated or manual? | Assess suitability of automation based on project type and user capability |
| Tool query | Query user on preferred UAT method and tooling |
| Method selection | Record method and tools in package metadata |

### 5. Script Update

| Step | Action |
|------|--------|
| Adapt scripts | Update test scripts to fit the selected method and tooling |
| Package alignment | Ensure all scripts are consistent with the execution plan |

### 6. Package Review and Update

| Step | Action |
|------|--------|
| Completeness check | Verify all scripts, the execution plan, and metadata are present |
| Final update | Apply any remaining corrections before packaging |
| Memory update | Write UAT state to `/vault/{project-slug}/memory/` via Sorter |

### 7. UAT Report and Package Delivery

| Step | Action |
|------|--------|
| UAT Report | Generate UAT Report summarizing the package contents |
| Package delivery | Send complete package to user |
| Memory finalize | Finalize memory entries |

The UAT Report is produced by UAT Create itself and does not trigger a QA self-invocation (ADR-011).

## Constraints

| Constraint | Rule |
|-----------|------|
| No coding | UAT Create does not write application code or build artifacts |
| User interaction | UAT Create interacts with the user to confirm test scope and method |
| Memory writes | All memory writes routed through Sorter (ADR-009) |
| Provider | TBD -- locked at Phase 06 kickoff (ADR-001) |

## Interfaces

### Inputs

| Input | Source | Format |
|-------|--------|--------|
| Handover from QA AI | `/vault/{project-slug}/handover/` | ADR-003 envelope |
| QA Report | `/vault/{project-slug}/docs/` | Markdown artifact |
| UAT Test Scripts | `/vault/{project-slug}/docs/` | Markdown artifact |
| User responses | User (direct) | Free-form text |

### Outputs

| Output | Destination | Format |
|--------|-------------|--------|
| UAT Report | `/vault/{project-slug}/docs/` | Markdown (artifact) |
| UAT Package | User (direct delivery) | Packaged scripts + execution plan |
| UAT Memory | `/vault/{project-slug}/memory/` via Sorter | Markdown |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[REQ-003 QA AI]]
- [[AAL Project Overview]]
