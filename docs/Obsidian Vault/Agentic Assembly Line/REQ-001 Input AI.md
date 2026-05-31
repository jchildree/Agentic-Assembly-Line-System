# REQ-001 Input AI

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Phase Gate:** Phase 03
**Source:** Excalidraw 01, 01.1, 01.2, 00

## Overview

Input AI is the first agent in the assembly line. It gathers, refines, and validates all project requirements before handing work to Build AI. It does not code, engineer, or build anything. It maintains the Obsidian Vault LLM memory and is the sole agent that interacts directly with the user during the requirements phase.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Project Initiation | Creates vault, names project, runs setup, accepts uploaded requirements, establishes languages needed for the project |
| Requirements Gathering | Updates/adds requirements based on uploaded or found files. Formats files. Updates LLM memory. Checks all requirement files are created. Searches web for quick references. |
| Requirements Review | Reviews repo files, docs, Obsidian Vault, and memory. Verifies required files are created and structured correctly. Outputs missing files or sections. Pass/Fail verdict. |
| Requirements Questioning | Creates questions for the user based on unknowns. Continues asking until all requirement files are complete. |
| Phase Handover | Reviews Input Report, verifies phase accuracy and document completion, creates Handover Report for Build AI, sets phase status, updates memory. |
| QA Response Handling | Receives QA questions or update requests. Responds. Participates in Makeover loop if response does not satisfy QA. |

## Workflow

### 1. Project Initiation

Input AI starts when a new project is opened or onboarded.

| Step | Action |
|------|--------|
| Vault setup | Create project vault at `/vault/{project-slug}/` |
| Project naming | Name the project; register in Phase Registry |
| Language declaration | Accept and record languages needed for this project |
| Existing file scan | Auto-detect any uploaded or existing requirement files |

If no files are found, Input AI moves immediately to Requirements Questioning. If files are found, Input AI auto-creates formatted docs from them.

### 2. Requirements Gathering

Input AI iterates until all requirement files are created and formatted.

| Step | Action |
|------|--------|
| Scan | Review repo files, `/vault/{project-slug}/docs/`, and memory |
| Update/create | Add or update requirement files based on findings |
| Format | Ensure all files follow project conventions |
| Web search | Search for quick references on subject matter; does not browse or engineer |
| Memory update | Write results to `/vault/{project-slug}/memory/input/` via Sorter |
| Completeness check | Verify all required files exist and are populated |

### 3. Requirements Review

Input AI performs a self-review pass before handover or before sending to QA.

| Check | Description |
|-------|-------------|
| File existence | All required files present in repo and docs |
| File structure | All files structured correctly per project conventions |
| Vault consistency | Obsidian Vault memory matches repo state |
| Missing sections | Any missing files or sections reported as output |

**Review verdict:**

- Pass + Build path: proceed to Phase Handover
- Pass + QA Review path: send to Requirements Questioning for accuracy update
- Fail: return to Requirements Gathering

### 4. Requirements Questioning

Triggered when review fails or QA sends questions back.

| Step | Action |
|------|--------|
| Gap analysis | Identify what is unknown or unresolved |
| Question generation | Create prioritized question list for the user |
| User interaction | Ask questions; accept and record answers |
| Loop | Continue until all requirement files are complete |
| QA path | After QA questions pass: send back to Requirements Review for accuracy |

### 5. Phase Handover (01.1)

Triggered after Requirements Review passes on the Build path.

| Step | Action |
|------|--------|
| Report review | Review the accumulated Input Report |
| Completeness check | Verify phase accuracy and document completion |
| Handover Report | Create Handover Report for Build AI (ADR-003 envelope + artifact) |
| Phase status | Set phase status in Phase Registry |
| Memory update | Update vault memory |
| Trigger | Signal orchestrator; Build AI workflow starts |

### 6. QA Handover Response (01.2)

Triggered when QA AI sends a question or update request via a Phase Status Report.

| Step | Action |
|------|--------|
| Receive | Read QA question or update request from handover |
| Respond | Generate response to QA query |
| Makeover check | Handover subagent validates: does response make sense? |
| If No | Makeover loop: Handover subagent queries QA for clarity, updates response, re-validates |
| If Yes | Generate Handover Report; update memory; send to Build AI |

## Constraints

| Constraint | Rule |
|-----------|------|
| No coding | Input AI does not write code, scripts, or build artifacts |
| No engineering | Input AI does not design systems or create technical implementations |
| Web search only | May search the web for subject-matter references; no browser automation |
| Language scope | Declares languages needed; does not use them |
| Memory writes | All memory writes routed through Sorter (ADR-009) |
| Provider | TBD -- locked at Phase 03 kickoff (ADR-001A) |

## Interfaces

### Inputs

| Input | Source | Format |
|-------|--------|--------|
| User requirements | User (direct) | Free-form text, uploaded files |
| QA questions | QA AI via Handover | ADR-003 envelope + Phase Status Report artifact |
| Existing project files | Vault / repo scan | Markdown, any |

### Outputs

| Output | Destination | Format |
|--------|-------------|--------|
| Requirement files | `/vault/{project-slug}/docs/` | Markdown |
| Input Memory | `/vault/{project-slug}/memory/input/` via Sorter | Markdown |
| Handover Report (to Build) | `/vault/{project-slug}/handover/` | ADR-003 envelope |
| Phase status update | Phase Registry | Registry row |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[REQ-002 Build AI]]
- [[REQ-003 QA AI]]
- [[AAL Project Overview]]
