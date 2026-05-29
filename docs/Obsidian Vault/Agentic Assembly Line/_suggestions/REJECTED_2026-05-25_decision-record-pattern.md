---
confidence: HIGH
source: docs/DECISION-2026-05-25-orchestration-multi-provider.md, docs/DECISION-2026-05-25-repo-structure-separate.md, docs/DECISION-2026-05-25-qa-memory-vault-acl.md
suggested: 2026-05-25
topic: patterns/decision-record
---

# Suggestion: Decision Record Pattern Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Decision Record Pattern.md`:

```markdown
# Decision Record Pattern

Lightweight records for Owner decisions that drive ADR content but are not themselves architectural decisions. Three exist as of 2026-05-25.

## When to Use Decision Records (vs ADRs)

| Type | Use When |
|------|---------|
| ADR | Architectural binding -- code must conform, CI enforces, Owner ratifies |
| Decision Record | Operational intent -- owner answer to a specific question, captured for traceability |

Decision Records precede ADRs. The Owner answers a grilling question; the PM records the answer; the ADR encodes it architecturally.

## File Naming

```
docs/DECISION-YYYY-MM-DD-<kebab-slug>.md
```

## Required Sections

- **What Was Decided** -- the owner's answer, verbatim or summarized
- **Why This Differs From Prior Assumption** -- what changed from the proposal
- **Consequences Folded Into the Project** -- ADRs affected, risks added, scope changes
- **Alternatives Considered** -- what was rejected and why
- **Related Artifacts** -- links to ADRs and docs
- **Next Action** -- immediate follow-up required

## Existing Decision Records

| ID | Topic |
|----|-------|
| DECISION-2026-05-25-orchestration-multi-provider | Heterogeneous providers (drives ADR-001) |
| DECISION-2026-05-25-repo-structure-separate | Separate repo, pinned dependency (drives ADR-001, ADR-004) |
| DECISION-2026-05-25-qa-memory-vault-acl | QA private memory inside shared vault (drives ADR-002) |
```

## Why

Three Decision Record files exist in `docs/` but the pattern is not documented anywhere in the vault. Future sessions need to know this pattern exists, how it differs from ADRs, and what the current records cover. HIGH confidence -- extracted directly from the three existing files.
