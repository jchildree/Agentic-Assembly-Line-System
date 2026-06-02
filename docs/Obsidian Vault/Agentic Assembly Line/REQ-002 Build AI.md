# REQ-002 Build AI

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Phase Gate:** Phase 04
**Source:** Excalidraw 02, 02.1, 02.2

## Overview

Build AI is the second agent in the assembly line. It receives a validated handover from Input AI and implements the project using only the declared languages. It uses Lazy Scaffolding (ADR-010) -- creating files, folders, schemas, and database structures only when needed. It uses the same Obsidian Vault as Input AI but primarily reads rather than writes.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Build Ingest | Reviews handover report and files from Input AI for accuracy and clarity. Identifies blockers and open questions. |
| Build Plans | Reviews phase report and declared languages. Plans the build using Lazy Scaffolding. |
| Build Builds | Executes the plan using subagents. Continues until phase is complete. |
| Completion Report | Generates Build Completion Report (HTML) for QA AI when build is done. |
| Input Report | When Build has questions or updates for Input AI, generates a Q&A Report or Question Report via subagent and sends to Input AI. |

## Workflow

### 1. Build Ingest

Triggered by a READY handover envelope from Input AI.

| Step | Action |
|------|--------|
| Ingest handover | Read and validate ADR-003 envelope |
| Read artifacts | Load all SHA-pinned artifacts from `source_files` |
| Accuracy review | Review files and reports for accuracy and clarity |
| Blocker check | Are there any blockers preventing build? |
| Question check | Are there open questions that must be answered before building? |

**Decision:**

- Blockers or questions found: generate Question/Blockers Report, RETURN to Input AI
- No blockers: proceed to Build Plans

### 2. Build Plans

| Step | Action |
|------|--------|
| Phase report review | Review phase requirements and scope |
| Language review | Confirm declared languages from handover `languages_declared` |
| Build plan | Plan all build steps in execution order |
| Lazy Scaffolding | Note what structures will be needed -- do not create them yet |
| Status check | Check current build status against requirements |

All structures (folders, schemas, database tables, config files, initial files) are identified here but not created until the build step that needs them executes (ADR-010).

### 3. Build Builds

| Step | Action |
|------|--------|
| Subagent dispatch | Launch subagents to execute the plan |
| Demand-driven creation | Create files, folders, schemas, and DB structures only at the moment needed |
| Progress tracking | Track completion against phase requirements |
| Loop | Continue until phase is complete |
| Memory update | Write build state to `/vault/{project-slug}/memory/build/` via Sorter |

### 4. Input Report (02.1)

Triggered when Build has questions or update requests for Input AI.

| Step | Action |
|------|--------|
| Collect | Gather questions and update requests from Build |
| Memory check | Subagent searches memory and requirements for existing answers |
| If answered | Create Q&A Report listing questions and found responses; send to Input AI |
| If unanswered | Create Question Report listing open questions; send to Input AI |
| Memory update | Update memory with findings |

Both report types are Artifacts (ADR-003) written to `/vault/{project-slug}/docs/` and SHA-pinned in a RETURNED handover envelope back to Input AI.

**Phase 04 code gap:** `build-ai-loop.js` currently passes questions directly in the BLOCK signal without spawning an Inquiry Subagent or searching memory. The memory search step and Q&A/Question Report generation are not yet implemented. This is a Phase 04 P1 item before Phase 05 starts.

### 5. Build Completion Report (02.2)

Triggered when Build determines the phase is complete.

| Step | Action |
|------|--------|
| Memory update | Finalize build memory entries |
| Report generation | Create Build Completion Report (HTML) |
| Report content | Phase build purpose summary, readable HTML report, phase overview, phase status, summary of files/folders/structures created, list of open non-blocking issues found during build |
| Output | Write report to `/vault/{project-slug}/docs/`; SHA-pin in handover envelope to QA AI |

The Build Completion Report fires a Report Event that triggers QA AI invocation (ADR-011).

## Lazy Scaffolding Detail

Per ADR-010, Build AI applies Lazy Scaffolding throughout the build:

| Structure | When Created |
|-----------|-------------|
| Folder | When first file in that folder is written |
| Schema | When first model instance is written |
| Database table | When first record insert is attempted |
| Config file | When first config value is needed |
| Any other file | When the build step that produces it executes |

## Constraints

| Constraint | Rule |
|-----------|------|
| Language scope | Only uses languages declared in handover `languages_declared` (ADR-003, ADR-008) |
| Lazy Scaffolding | No skeleton, stubs, or placeholder files at plan time (ADR-010) |
| Questions to Input | If questions arise, must route through Input AI -- does not ask user directly |
| Provider | Claude Code (Anthropic SDK/CLI) -- locked (ADR-001) |
| Memory writes | All memory writes routed through Sorter (ADR-009) |

## Interfaces

### Inputs

| Input | Source | Format |
|-------|--------|--------|
| Handover from Input AI | `/vault/{project-slug}/handover/` | ADR-003 envelope |
| Requirement artifacts | `/vault/{project-slug}/docs/` | Markdown |
| Input AI response (to questions) | `/vault/{project-slug}/handover/` | ADR-003 envelope + Q&A artifact |

### Outputs

| Output | Destination | Format |
|--------|-------------|--------|
| Q&A Report or Question Report | `/vault/{project-slug}/docs/` | Markdown (artifact) |
| Build Completion Report | `/vault/{project-slug}/docs/` | HTML (artifact) |
| Handover to QA AI | `/vault/{project-slug}/handover/` | ADR-003 envelope |
| RETURNED handover to Input AI | `/vault/{project-slug}/handover/` | ADR-003 envelope (RETURNED status) |
| Build Memory | `/vault/{project-slug}/memory/build/` via Sorter | Markdown |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-010 Demand-Driven Build Scaffolding]]
- [[REQ-001 Input AI]]
- [[REQ-003 QA AI]]
- [[AAL Project Overview]]
