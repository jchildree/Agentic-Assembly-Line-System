---
confidence: MEDIUM
source: docs/ADR-004-phase-registry-binding.md (Decision section), .claude/skills/phase/SKILL.md
suggested: 2026-05-25
topic: governance/phase-skill-binding
---

# Suggestion: Phase Skill Binding Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Phase Skill Binding.md`:

```markdown
# Phase Skill Binding

AAL adopts `phase-status-skill` v1.0 as-shipped (per ADR-004). This note documents how the skill binds to AAL's specific registry.

## Binding Resolution Order (per phase skill)

1. User names the project or path explicitly
2. `CLAUDE.md` declares `phase-status: docs/phase-status/INDEX.md`
3. Skill searches working directory for `docs/phase-status/INDEX.md`
4. Default assumption: `docs/phase-status/`
5. If none found: halt and ask

For AAL the binding is via option 3: `docs/phase-status/INDEX.md` exists and is the canonical registry.

## Key Commands

| Command | What It Does |
|---------|-------------|
| `/phase` | Current snapshot (<= 12 lines) |
| `/phase status` | Same as above |
| `/phase transition [##]` | Record a validated phase change |
| `/phase impact [adr-###]` | Show which phases an ADR touches |
| `/phase audit` | Check registry for invariant violations |
| `/phase long` | Full report |

## Snapshot Format

```
FOCUS:     Phase 01 -- Foundation & Governance. [one-line state]
UNBLOCKED: [list with reason]
DORMANT:   [list with waiting gates]
COMPLETE:  [list]
```

## What Agents Cannot Do

- Agents (Input AI, Build AI, QA AI) may propose transitions
- Only the Owner (Joseph Childree) may ratify
- Ratification requires at least one ACCEPTED ADR as evidence
- PROPOSED ADRs do not unblock phases
```

## Why

ADR-004 says "AAL adopts phase-status-skill v1.0 as-shipped" but gives no guidance on how to invoke it or what the AAL-specific binding looks like. The phase skill itself has a generic binding algorithm. Documenting the intersection -- how the skill finds AAL's registry, what commands exist, what agents can and cannot do -- prevents agents from incorrectly inferring phase transitions or misusing the skill. MEDIUM confidence -- inferred from ADR-004 and phase skill source.
