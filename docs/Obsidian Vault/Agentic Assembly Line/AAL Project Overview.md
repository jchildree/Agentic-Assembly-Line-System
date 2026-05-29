# AAL Project Overview

**Project:** Agentic Assembly Line (AAL)
**Owner:** Joseph Childree
**Current Phase:** 01 -- Foundation & Governance (FOCUS)

## What It Is

Multi-agent software delivery pipeline where three specialist agents run on three different model providers and pass work through filesystem-mediated handovers. No in-process state crosses providers.

## The Three Agents

| Agent | Provider | Role |
|-------|----------|------|
| Input AI | TBD (ADR-001A, Phase 03) | Gather and refine requirements |
| Build AI | Claude Code (Anthropic) | Implement against handover spec |
| QA AI | OpenAI API | Independently review Build output |

## Why Heterogeneous Providers

QA reviewing Build's work on the same model = shared model voice = weak independence. Different providers means genuinely independent review. Also enables best-tool-per-lane selection.

## The Assembly Line Flow

```text
Input AI → Build AI → QA AI → UAT → Owner approval
              ↑_____________________|  (QA can return to Input)
```

## Key Architectural Choices

- **Orchestrator:** Thin Node.js state machine. No inference. Coordinates adapters.
- **Memory:** Single Obsidian vault with ACL-enforced write zones.
- **Handover:** Strict YAML-frontmatter Markdown envelope. Schema-validated in CI.
- **Governance:** Phase Registry with one-FOCUS invariant. Owner-only transitions.

## Phase Status (2026-05-25)

| Phase | Title | Status |
|-------|-------|--------|
| 01 | Foundation & Governance | **FOCUS** |
| 02 | Shared Memory Substrate | DORMANT → UNBLOCKED on ADR-001+002 |
| 03 | Input AI | DORMANT |
| 04 | Build AI | DORMANT |
| 05 | QA AI | DORMANT |
| 06 | UAT Create | DORMANT |
| 07 | Integration & Ratification | DORMANT |

---

## Related Notes

- [[ADR Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[AAL Orchestrator State Machine]]
- [[AAL Vault Folder Layout]]
- [[AAL Phase Registry]]
