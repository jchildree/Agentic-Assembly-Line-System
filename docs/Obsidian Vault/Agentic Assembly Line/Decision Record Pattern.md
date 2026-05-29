# Decision Record Pattern

Lightweight records for Owner decisions that drive ADR content but are not themselves architectural decisions.

## Decision Records vs ADRs

| Type | Use When |
|------|---------|
| ADR | Architectural binding -- code must conform, CI enforces, Owner ratifies |
| Decision Record | Operational intent -- Owner answer to a specific question, captured for traceability |

Decision Records precede ADRs. The Owner answers a grilling question; the answer is recorded; the ADR encodes it architecturally.

## File Naming

```text
docs/DECISION-YYYY-MM-DD-<kebab-slug>.md
```

## Required Sections

- **What Was Decided** -- the Owner's answer, verbatim or summarized
- **Why This Differs From Prior Assumption** -- what changed from the proposal
- **Consequences Folded Into the Project** -- ADRs affected, risks added, scope changes
- **Alternatives Considered** -- what was rejected and why
- **Related Artifacts** -- links to ADRs and docs
- **Next Action** -- immediate follow-up required

## Existing Decision Records

| File | Topic | Drives |
|------|-------|--------|
| DECISION-2026-05-25-orchestration-multi-provider | Heterogeneous providers | ADR-001 |
| DECISION-2026-05-25-repo-structure-separate | Separate repo, pinned dependency | ADR-001, ADR-004 |
| DECISION-2026-05-25-qa-memory-vault-acl | QA private memory inside shared vault | ADR-002 |

---

## Related Notes

- [[ADR Registry]]
- [[AAL Project Overview]]
