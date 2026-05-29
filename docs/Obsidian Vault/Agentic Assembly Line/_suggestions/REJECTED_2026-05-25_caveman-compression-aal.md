---
confidence: MEDIUM
source: docs/ADR-001-orchestration-multi-provider-federation.md (Provider-Specific Notes, line 129), docs/INDEX.md (ADR-005 draft entry)
suggested: 2026-05-25
topic: patterns/caveman-compression-aal
---

# Suggestion: Caveman Compression in AAL Context Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Caveman Compression AAL.md`:

```markdown
# Caveman Compression in AAL

Caveman compression is a token-reduction communication style applied to agent output. In AAL, it is a planned policy (ADR-005, forthcoming) that gates Phase 04 (Build AI).

## Current State (as of 2026-05-25)

ADR-005 is in DRAFT status. Phase 04 is DORMANT. No compression policy is in force yet.

ADR-001 notes: "Build AI / Claude: Invoked via Claude Code SDK or local Claude Code CLI in scripted mode. Caveman compression applied per ADR-005 (forthcoming)."

## What ADR-005 Will Govern

- Which agents apply caveman compression (Build AI confirmed; others TBD)
- At what intensity level (lite / full / ultra)
- Whether compression applies to handover bodies or only to agent internal reasoning
- Whether QA AI receives compressed handovers or full-form

## Caveman Modes (from global skill)

| Mode | Description |
|------|-----------|
| lite | Drop obvious filler; keep articles |
| full | Drop articles and filler; fragments OK (default) |
| ultra | Maximum compression; terse to the point of abruptness |

## Why This Matters for AAL

Build AI runs on Claude Code which supports caveman mode natively via hook. QA AI runs on OpenAI API which does not have the caveman hook. ADR-005 must define whether compression is applied at the handover layer (visible to QA) or only in Build AI's internal work.
```

## Why

ADR-001 explicitly mentions caveman compression as something Build AI applies "per ADR-005 (forthcoming)." ADR-005 is a Phase 04 gate. Future sessions working on Phase 04 will encounter this reference. The note captures what is known now and what remains TBD, preventing agents from either ignoring the policy or inventing one prematurely. MEDIUM confidence -- caveman mode behavior inferred from skill source; ADR-005 scope inferred from ADR-001 context.
