---
confidence: HIGH
source: .claude/hooks/wiki-memory-inject.js (lines 39-56)
suggested: 2026-05-25
topic: vault/master-index
---

# Suggestion: Create Master Index Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Agentic Assembly Line Index.md`:

```markdown
# Agentic Assembly Line Index

**Project:** Agentic Assembly Line (AAL)
**Owner:** Joseph Childree
**Phase:** 01 -- Foundation & Governance (FOCUS as of 2026-05-25)

## Core Architecture

- [[AAL Project Overview]] -- system summary, agent table, phase table
- [[AAL Orchestrator State Machine]] -- run states, adapter interface
- [[AAL Vault Folder Layout]] -- zone map, ACL summary

## ADRs

- [[ADR Registry]] -- all ADRs with status
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]

## Governance

- [[AAL Phase Registry]] -- current phase table and ADR impact matrix

## Hooks

- [[Check-Encoding Hook]] -- blocks em-dash and smart quotes in any written file
- [[Wiki Memory Inject Hook]] -- injects this index at session start
```

## Why

`wiki-memory-inject.js` scans for a file ending in `Index.md` in the vault subdirectory and injects it at every session start (capped at 8KB). The current `ADR Index.md` file ends in "Index.md" and would be injected instead -- but it only covers ADRs, not the full project. A dedicated master index ensures Claude gets full project context on every session start, not just ADR links.
