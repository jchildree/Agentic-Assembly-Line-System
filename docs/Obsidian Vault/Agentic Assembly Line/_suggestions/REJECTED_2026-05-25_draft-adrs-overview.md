---
confidence: MEDIUM
source: docs/INDEX.md (Draft ADRs table), docs/IMPACT-MATRIX.md
suggested: 2026-05-25
topic: adrs/draft-adrs-overview
---

# Suggestion: Draft ADRs Overview Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Draft ADRs Overview.md`:

```markdown
# Draft ADRs Overview

ADRs planned but not yet authored. Each gates a future phase. Owner ratifies when the phase kickoff arrives.

## ADR-005 -- Caveman Compression Policy per Agent

**Gate:** Phase 04 (Build AI)
**Status:** DRAFT
**Topic:** Rules governing which agents use caveman token-compression and at what intensity level. Standardizes agent communication cost across providers.

## ADR-006 -- UAT Mode Policy

**Gate:** Phase 06 (UAT Create)
**Status:** DRAFT
**Topic:** Manual UAT is the default. Automation is opt-in. Defines the conditions under which the Owner may delegate UAT sign-off.

## ADR-007 -- Web Search Policy

**Gate:** Phase 03 secondary (Input AI)
**Status:** DRAFT
**Topic:** Which agents may use web search, what source-confidence rules apply, and how web-sourced content is flagged in handovers.

## ADR-008 -- Language Scope Discipline

**Gate:** Phase 04 secondary (Build AI)
**Status:** DRAFT
**Topic:** Enforcement mechanism for `languages_declared` in the handover envelope. Defines what Build AI must do when it encounters a use case outside declared scope.

## ADR-001A -- Input AI Provider Selection

**Gate:** Phase 03 final gate
**Status:** PLANNED
**Topic:** Sub-ADR of ADR-001. Locks the provider for Input AI. Owner-named candidates: Gemini, Siri-class assistant, or another option. Placeholder name: "OpenClaw".

## Authoring Rule

Draft ADRs are authored at the kickoff of the phase they gate. Do not author ahead of schedule -- the decision context may not yet be available.
```

## Why

ADR-005 through ADR-008 and ADR-001A are referenced throughout the ADR Index and Phase Registry as gating conditions. Future agents and sessions will encounter these references without context. A single note explaining what each draft ADR covers prevents agents from trying to implement them prematurely or misunderstanding phase gates. MEDIUM confidence -- content inferred from titles and context in INDEX.md and IMPACT-MATRIX.md; not yet authored as full ADRs.
