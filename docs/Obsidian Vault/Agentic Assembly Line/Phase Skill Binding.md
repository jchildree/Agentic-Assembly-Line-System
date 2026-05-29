# Phase Skill Binding

AAL adopts `phase-status-skill` v1.0 as-shipped (per ADR-004). This note documents how the skill binds to AAL's specific phase registry.

## Binding Resolution Order

1. User names the project or path explicitly
2. `CLAUDE.md` declares `phase-status: docs/phase-status/INDEX.md`
3. Skill searches working directory for `docs/phase-status/INDEX.md`
4. Default assumption: `docs/phase-status/`
5. If none found: halt and ask

For AAL, binding is via option 3: `docs/phase-status/INDEX.md` exists and is the canonical registry.

## Key Commands

| Command | What It Does |
|---------|-------------|
| `/phase` | Current snapshot (under 12 lines) |
| `/phase status` | Same as above |
| `/phase transition [##]` | Record a validated phase change |
| `/phase impact [adr-###]` | Show which phases an ADR touches |
| `/phase audit` | Check registry for invariant violations |
| `/phase long` | Full report |

## Snapshot Format

```text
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

---

## Related Notes

- [[ADR-004 Phase Registry Governance]]
- [[AAL Phase Registry]]
