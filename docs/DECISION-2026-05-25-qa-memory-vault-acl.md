# Decision: QA Private Memory Inside Shared Vault, Enforced by ACL Hook

**Decision ID:** DECISION-2026-05-25-qa-memory-vault-acl
**Date:** 2026-05-25
**Recorded by:** Joseph Childree (PM / Validation Lead)
**Project:** Agentic Assembly Line (AAL)
**Type:** Operational (memory architecture → drives ADR-002)
**Status:** Recorded — encoded in ADR-002 (PROPOSED)
**Owner answer:** Same vault, different folder, with read-write ACL via hook.

---

## What Was Decided

The QA AI's private memory lives **inside the single shared Obsidian vault**, in folders that no other agent may read or write, with enforcement provided by a programmatic ACL hook (`/hooks/vault-acl.js`) rather than by filesystem permissions or separate vaults.

Specifically:

- `/vault/qa-only/` — QA write; Input none; Build none.
- `/vault/qa-reports/` — QA write; Input read; Build read.
- `/vault/shared/` — Input write; Build write (scoped); QA read.

## Why This Choice

- **One vault, one history.** Search, backlinks, and git history all stay coherent. No "which vault has the answer" friction.
- **Programmatic enforcement.** Filesystem permissions die at the first `git pull`. The hook survives because it runs at write-time, reading a checked-in ACL map (`/vault/.vault-acl.json`).
- **QA stays unbiased.** QA's private analysis notes (`/qa-only/`) cannot be seen by the agent it's reviewing. Its published reports (`/qa-reports/`) are visible — that's the intended channel.
- **Auditable.** Every write is logged. Every violation is logged. Three violations in one run halts the offending agent.

## Engineering Implications

Phase 02 now has a real engineering deliverable beyond just the vault layout: the **ACL hook itself**. This is captured in ADR-002 §Implementation Notes. Specifically:

- `vault-acl.js` hook implementation.
- `.vault-acl.json` schema and initial agent permission map.
- `validate-vault-acl.yml` CI workflow (dry-runs the hook on every vault-touching PR).
- `npm run aal:vault:audit` command for ad-hoc audit reports.

This was a **larger surface** than the Phase 02 scope as originally drafted in proposal v1.0. The proposal is bumping to v1.1 to reflect this.

## Alternatives Rejected

1. **Sibling folder gitignored from the vault.** Simple, but disconnects QA's notes from version control — losing audit trail.
2. **Completely separate Obsidian vault.** Highest isolation, but two indexes, two backlink graphs, two git histories. Friction outweighs the marginal isolation gain.

## Consequences

| Positive | Negative |
|----------|----------|
| One vault, one history, one search | A misconfigured ACL map can lock all agents out at once |
| Audit log of every write | Hook adds a small latency on every write |
| QA isolation preserved without separate infrastructure | Hook complexity is real engineering work in Phase 02 |
| ACL changes go through PR review | Three-strike halt could pause a run on a transient bug |

## Related Artifacts

- `adr/ADR-002-memory-vault-acl-hook.md` — the architectural record.
- `adr/ADR-003-handover-provider-neutral-envelope.md` — defines `/vault/handover/` shape.
- `phase-status/INDEX.md` — Phase 02 gating remains ADR-001 + ADR-002.

## Next Action

Owner ratifies ADR-002 (PROPOSED → ACCEPTED). Phase 02 unblocks the moment ADR-001 also lands.

---

**Signed:** Joseph Childree
