# REQ-005 Memory System

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Phase Gate:** Phase 03
**Source:** Excalidraw 05, 05.1, 05.2

## Overview

The Memory System is the persistence layer for the Agentic Assembly Line. It consists of a two-level vault (global and per-project), a Sorter routing script, and an Auditing SubAgent. All agent memory writes are routed through the Sorter before reaching the vault (ADR-009). The vault structure and access controls are governed by ADR-002.

## Vault Zones

Two levels: global (cross-project) and per-project (re-instanced per project slug).

### Global Zones (`/vault/`)

| Zone | Purpose |
|------|---------|
| `memory/input/` | Non-project Input AI memories or reusable cross-project memories |
| `memory/build/` | Non-project Build AI memories or reusable cross-project memories |
| `memory/qa/` | Non-project QA memories -- private to QA AI |
| `docs/` | Global ADRs, skills, and cross-project reference docs |
| `queries/` | Cross-project query history |
| `tools/` | Global tools, code snippets, repos, language configurations |

### Per-Project Zones (`/vault/{project-slug}/`)

| Zone | Description |
|------|-------------|
| `memory/input/` | Input AI RAM -- recent chats, decisions, docs, ADRs, reports. Older entries appended to Project Docs, Queries, or Tools as needed. |
| `memory/build/` | Build AI RAM -- build chats, issues, decisions, repeated code. Older entries appended to Project Docs, Queries, or Tools as needed. |
| `memory/qa/` | QA private memory -- Staging List, Checkpoints. Not visible to Input or Build. |
| `docs/` | Project ADRs, requirements, drawings, reports, open and closed items |
| `queries/` | Project query history, repeated code tracking, statistics |
| `handover/` | ADR-003 envelope files only |

### Tools Zone (Global and Per-Project)

The Tools zone stores:

- Languages used per project
- Installed tools and their configurations
- Code snippets, versions, repos, and language data across all projects
- Other reusable data

### Queries Zone

The Queries zone stores:

- Saved search requests from all agents and the user
- Repeated code patterns (tracked at a configurable threshold)
- Skill, Tool, Token, Chat, Coding, and MCP usage statistics

## Sorter

The Sorter (ADR-009) routes all memory writes and query outputs. It is a deterministic routing script with an LLM fallback for ambiguous cases.

### Add Path (no output required)

Triggered when an agent writes new memory.

| Step | Decision |
|------|----------|
| Source identification | Where did the input come from? (User, Input, Build, QA, Other) |
| Scope check | Is this query project-specific? |
| Location check | Is a memory location explicitly declared? |
| Content classification | What is the subject or description of the addition? |
| Tag addition | Add routing tags if missing |
| Output | Write to classified location; trigger Auditing SubAgent |

### Update Path (no output required)

Triggered when an agent updates existing memory.

| Step | Decision |
|------|----------|
| Source identification | Where did the input come from? |
| Target identification | Which file does this update? |
| Location confirmation | Confirm file location |
| Tag update | Update routing tags if needed |
| Output | Write update; trigger Auditing SubAgent |

### Output Path (output required)

Triggered when an agent or user queries memory.

**User Query:**

Check memory blocks in order: Project Docs, Queries, Input, Build, QA, Tools. Does not stop at the first answer -- checks all blocks to ensure accuracy. Uses indexing and pagination (cursor-based) to speed up the search. Triggers Auditing SubAgent on result.

**AI Query:**

Who does the answer need to go to? Checks the asking agent's own memory first, then searches: Input, Project Docs, Build, Queries, QA, Tools (no repeated checks). Triggers Auditing SubAgent on result.

## Auditing SubAgent

The Auditing SubAgent (Excalidraw 05.2) runs after Sorter Add and Output operations. It maintains memory quality and organization.

### Update Package

Triggered after a Sorter Add or Update.

| Component | Description |
|-----------|-------------|
| Links | Links to affected memory files |
| Change summary | Summary of what changed |
| TODO lists | Outstanding items identified by the update |
| Tags | Routing tags for the updated content |
| Related check | Checks and prompts if related updates are needed |

### Output Package

Triggered after a Sorter Output (query result).

| Component | Description |
|-----------|-------------|
| Links | Links to source memory files |
| Output summary | Summary of the answer |
| Full answer | Complete memory content or response |
| Tags | Routing tags |
| Delivery | Packages output for correct landing (User or AI destination) |

### Audit Memory

Runs on a scheduled interval and on-demand.

| Trigger | Action |
|---------|--------|
| Scheduled (hourly) | Cross-vault check: one vault is "Head", compared against the others one at a time, then Head swaps and process repeats |
| On update request | Parallel stack run -- starts optimizing from the point of the update |
| Continuous | Watches Output Packages to catch repeated queries, errors, and usage patterns |
| Continuous | Organizes memory structure based on observed usage |

## Constraints

| Constraint | Rule |
|-----------|------|
| Global memory scope | `/vault/memory/` stores only non-project state or reusable cross-project memories (ADR-002) |
| All writes via Sorter | No agent writes to vault directly -- all routes through Sorter (ADR-009) |
| QA privacy | QA memory is not visible to Input AI or Build AI (ADR-002) |
| Cursor pagination | Large query results use cursor-based pagination to avoid context overflow |

---

## Related Notes

- [[ADR-002 Vault ACL Architecture]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[AAL Vault Folder Layout]]
- [[REQ-001 Input AI]]
- [[REQ-002 Build AI]]
- [[REQ-003 QA AI]]
- [[AAL Project Overview]]
