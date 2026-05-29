# ADR-011: QA Event-Driven Monitoring

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-011
**Status:** PROPOSED
**Date:** 2026-05-26
**Authors:** Joseph Childree
**Affected Layers:** QA Agent · Orchestration · Memory

---

## Context

QA AI must review everything Input AI and Build AI produce -- requirement docs, handover reports, build artifacts, and memory updates. The naive approach is a persistent QA session that monitors all activity as it happens.

A persistent session has two problems:

1. **Token burn:** Input + Build run for minutes to hours. A persistent QA session accumulates tokens at idle across the entire duration, paying for context it is not actively using.
2. **Stale awareness:** Even a persistent session cannot "react" to writes in real time on most provider APIs. It must be polled or re-invoked anyway.

The event-driven alternative invokes QA only when something actionable has been written, gives QA a curated delta to review, and lets QA release the connection immediately after acting.

---

## Decision

**Primary Decision:** QA AI runs as an event-driven process. The orchestrator invokes QA when a recognized Report Event fires. Between invocations, the Sorter maintains the QA Staging List so QA reads only the delta since its last Checkpoint.

| Aspect | Details |
|--------|---------|
| **QA invocation** | Triggered by Report Events only -- not by a timer or a persistent session |
| **Staging List** | `pending-review.md` in `/vault/{project-slug}/memory/qa/` -- maintained by the Sorter, appended on every relevant Input/Build write |
| **Checkpoint** | After reviewing, QA writes a Checkpoint marker to its memory zone; the next invocation starts from that Checkpoint |
| **Delta reads** | O(delta) reads per invocation -- QA reads only new items since its last Checkpoint, not all accumulated memory |
| **UAT Report exception** | UAT Report is produced by QA itself and does not trigger a QA self-invocation |

---

## Report Events (Trigger Conditions)

| Event | Producing Agent | Artifact Type |
|-------|----------------|---------------|
| Q&A Report written to `{project-slug}/docs/` | Build AI subagent | `qa-report` |
| Question Report written to `{project-slug}/docs/` | Build AI subagent | `question-report` |
| Build Completion Report written to `{project-slug}/docs/` | Build AI | `build-completion-report` |
| Phase Status Report written to `{project-slug}/docs/` | QA subagent | `phase-status-report` |

---

## Invocation Sequence

```
Input/Build writes -> Sorter routes -> appends to pending-review.md
                                              |
Report Event fires -> Orchestrator invokes QA -> QA reads Staging delta -> checkpoints -> acts -> releases
```

QA invocation steps:

1. Read `pending-review.md` from last Checkpoint
2. Review new items against existing requirements and build state
3. Produce output -- report, questions, or no-op if nothing actionable
4. Write new Checkpoint marker to `/vault/{project-slug}/memory/qa/`
5. Release control to orchestrator

---

## Why QA Avoids Playing Catch-Up

The Sorter appends to the Staging List on every relevant write from Input or Build. QA does not need to scan all memory to understand what changed -- the Sorter pre-curates the delta. Each invocation is O(delta), not O(all memory).

---

## Why This Pattern Over Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Persistent QA session | Token burn across full Input + Build duration; provider connection held for hours |
| Phase-boundary-only invocation | Delta per invocation too large; loses granularity for mid-phase issues |
| QA reads all memory on each invocation | O(n) reads per invocation; grows without bound |
| Polling on a timer | Arbitrary cadence; either too frequent (wasteful) or too infrequent (delayed detection) |

---

## Consequences

| Positive | Negative |
|----------|----------|
| Token cost proportional to QA activity, not Input + Build duration | QA is not aware of writes that do not produce a Report Event |
| Staging List maintained by Sorter -- no per-write QA wiring needed | Checkpoint logic must be correctly maintained across provider restarts |
| O(delta) reads per invocation -- scales with project size | Sorter must reliably append to the Staging List or QA misses items |
| QA independence preserved -- separate session per invocation | Orchestrator must correctly detect Report Events and trigger QA |

---

## Related ADRs

- **ADR-009:** Sorter Memory Routing (the component that maintains the Staging List)
- **ADR-002:** Memory Architecture -- Single Vault with ACL Hook (the `memory/qa/` zone)
- **ADR-001:** Multi-Provider Agent Federation (QA uses a separate provider for independence)
- **REQ-003:** QA AI (the agent that runs under this model)

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
