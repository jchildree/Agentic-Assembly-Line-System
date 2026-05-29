---
confidence: HIGH
source: docs/ADR-002-memory-vault-acl-hook.md (lines 172-177), docs/ADR-003-handover-provider-neutral-envelope.md (lines 201-205)
suggested: 2026-05-25
topic: patterns/three-law-readable-code
---

# Suggestion: Three-Law Readable-Code Compliance Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Three-Law Readable-Code.md`:

```markdown
# Three-Law Readable-Code

A code quality standard applied to all AAL implementation code. Cited explicitly in ADR-002 and ADR-003 compliance sections.

## The Three Laws

**Law 1 -- Names reveal intent.**
No abbreviations in business logic. Full words only.
Example: `checkWritePermitted`, `recordViolation`, `AAL_VAULT_ROOT` -- not `chkWP`, `recV`, `VR`.

**Law 2 -- One thing.**
Each function has one job. No multipurpose helpers.
Example: `checkWritePermitted` checks. `recordWrite` records success. `recordViolation` records failure. None does two.

**Law 3 -- Comments explain why, not what.**
Comment explains the non-obvious constraint or invariant, not what `fs.readFileSync` does.
Example: "Why this hook exists: providers cannot enforce write scopes on themselves. One bad write inside the wrong folder corrupts the cross-agent contract."

## ADR Compliance Sections

Every ADR with an Implementation Notes section includes a "Three-Law Readable-Code Compliance" block verifying each law is met. This is structural, not decorative -- failing compliance blocks ratification.

## Applied In

- `vault-acl.js` (ADR-002)
- Handover schema field names (ADR-003)
- All orchestrator and adapter source files
```

## Why

ADR-002 and ADR-003 both include an explicit "Three-Law Readable-Code Compliance" section. The standard is cited as a ratification requirement but never defined in the vault. Every future ADR with implementation notes will reference it. Needs its own note so agents can link to it and apply it consistently.
