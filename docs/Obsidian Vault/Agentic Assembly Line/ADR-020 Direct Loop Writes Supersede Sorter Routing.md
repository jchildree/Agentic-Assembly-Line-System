# ADR-020 Direct Loop Writes Supersede Sorter Routing

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-020
**Status:** ACCEPTED
**Ratified:** 2026-06-14 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-14
**Authors:** Joseph Childree
**Affected Layers:** Orchestration - Memory
**Supersedes:** ADR-009

---

## Context

ADR-009 specified a Sorter routing layer: a non-bypassable pre-write hook that would classify every vault write by source agent, project scope, and content type before it landed. The Sorter was designed to centralize vault layout knowledge and maintain the QA Staging List as a side effect.

The Sorter was never implemented. `orchestrator/sorter.js` existed as a stub with no runtime callers. It was deleted in Phase 07 as dead code.

Meanwhile, the three agent loops (input-ai-loop, build-ai-loop, qa-ai-loop) accumulated direct writes: they call `appendEntry` in `orchestrator/artifact-log.js` to maintain the Staging List, and they call vault-acl's `checkWritePermitted` and `recordWrite` directly. The staging-list concern was split in Phase 08 into two focused modules (artifact-log, qa-staging-cursor), both called directly by the loops.

The Sorter's two stated jobs -- routing classification and Staging List maintenance -- are now handled by simpler, direct mechanisms:

- **Routing/classification:** The loops know their own agent ID and project slug from the orchestrator. They write to fixed, well-known paths. There is no ambiguous content that requires dynamic classification.
- **Staging List maintenance:** `artifact-log.appendEntry` is called explicitly at each handover write. The call site is in the loop itself, so QA always sees exactly the writes that the loop decided were relevant.

---

## Decision

Loops write directly to vault paths and to `artifact-log.js`. No routing layer sits between an agent loop and a vault write.

ACL enforcement remains via `hooks/vault-acl.js` (`checkWritePermitted` + `recordWrite`), called at each write site. This preserves ADR-002's permission model without the Sorter.

The Staging List is maintained by explicit `appendEntry` calls in the loop at the point of each handover write, not as a routing side effect.

---

## Why Direct Writes Over a Routing Layer

The routing problem ADR-009 was solving does not exist in practice. Each agent loop knows exactly what it is writing and where it belongs:

- Input AI writes handovers to `{projectSlug}/handover/`
- Build AI writes build completion reports to `{projectSlug}/docs/` and handovers to `{projectSlug}/handover/`
- QA AI writes QA reports to `{projectSlug}/docs/` and handovers to `{projectSlug}/handover/`

No write is ambiguous. No reclassification has ever been needed. The LLM fallback in ADR-009 was complexity added for a class of problem that does not occur in the actual write pattern.

Direct writes are:
- Auditable at the call site (no hidden side effects)
- Testable per loop without a routing harness
- Simpler to reason about when a write fails (the error is in the loop, not a routing layer)

---

## Why Not Re-implement the Sorter

The Sorter adds a routing abstraction that is only useful when write destinations are unknown at call time. In AAL, destinations are known at loop design time. The abstraction would add latency, a new failure mode, and test complexity in exchange for flexibility the system does not need.

If the vault layout changes materially in the future (multi-project, dynamic zone routing), the routing layer question should be re-evaluated then, not pre-built now.

---

## Consequences

| Positive | Negative |
|----------|----------|
| No unimplemented architectural layer in the codebase | ADR-009 routing guarantees (non-bypassable, reclassification) not enforceable |
| Write sites are explicit and traceable | Adding a new agent requires updating that agent's loop, not a central router |
| ACL enforcement preserved via vault-acl.js | Global/project memory enforcement is convention, not automated reclassification |
| Staging List content is explicitly controlled by the loop | QA sees only what the loop chose to append, not a full audit of all vault writes |

---

## Migration

No migration required. The Sorter was never called at runtime. The direct-write pattern was already in place before this ADR was written.

---

## Related Notes

- [[ADR-009 Sorter Memory Routing]] (superseded)
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-019 Module Interface Contracts and Error Hierarchy]]
