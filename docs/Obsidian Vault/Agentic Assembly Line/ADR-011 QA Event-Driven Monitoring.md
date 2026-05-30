# ADR-011 QA Event-Driven Monitoring

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Affected Layers:** QA Agent - Orchestration - Memory

## Context

QA must stay aware of everything Input and Build produce without holding a provider connection open for the entire run. This ADR sets the invocation model and the mechanism that keeps QA's per-invocation cost bounded.

## Decision

QA AI runs as an event-driven process, not a persistent session. The orchestrator invokes QA when a recognized Report Event fires. Between invocations, the Sorter maintains the QA Staging List (`/vault/{project-slug}/memory/qa/pending-review.md`) so QA reads only the delta since its last Checkpoint -- never re-reading all accumulated memory.

## Report Events (Trigger Conditions)

Report Events fire only on writes by monitored agents (Input AI, Build AI). QA-lane-authored artifacts never self-trigger QA.

| Event | Producing Agent | Artifact Type |
|-------|----------------|---------------|
| Q&A Report written to `{project-slug}/docs/` | Build AI | `qa-report` |
| Question Report written to `{project-slug}/docs/` | Build AI | `question-report` |
| Build Completion Report written to `{project-slug}/docs/` | Build AI | `build-completion-report` |

QA-authored artifacts -- UAT Report and Phase Status Report -- never trigger a QA invocation. When QA review of phase status is needed, the orchestrator invokes QA explicitly via the phase-handover workflow, not via a Report Event.

## Why Not Persistent

A persistent QA session burns tokens and holds a provider API connection for the entire Input + Build duration, which spans many minutes to hours. Event-driven gives equivalent awareness -- QA reads everything written since its last Checkpoint -- at a fraction of the cost.

## How QA Avoids Playing Catch-Up

The Sorter appends to the Staging List on every relevant write from Input or Build. QA reads only the Staging List delta on each invocation, not all memory. After reviewing, QA writes a Checkpoint marker. The next invocation starts from that Checkpoint.

```text
Input/Build writes -> Sorter routes -> appends to pending-review.md
                                              |
Report Event fires -> Orchestrator invokes QA -> QA reads Staging delta -> checkpoints -> acts
```

QA is never catching up because the Sorter does the continuous aggregation. QA reviews a pre-curated, timestamped delta -- O(delta) reads per invocation, not O(all memory).

## QA Invocation Steps

1. Read `pending-review.md` from last Checkpoint
2. Review new items against existing requirements and build state
3. Produce output -- report, questions, or no-op if nothing actionable
4. Write new Checkpoint marker to `/vault/{project-slug}/memory/qa/`
5. Release control to orchestrator

## Consequences

| Positive | Negative |
|----------|----------|
| QA cost is O(delta), not O(all memory) | Depends on the Sorter reliably maintaining the Staging List |
| No provider connection held between events | Checkpoint bookkeeping must be correct or QA re-reads or skips |
| Mid-phase issues caught, not just at phase boundaries | Event storms could invoke QA frequently |

## Considered Alternatives

| Alternative | Rejection |
|-------------|-----------|
| Persistent QA session | Token burn + provider connection held for full Input/Build duration |
| Phase-boundary-only invocation | Delta per invocation too large; loses granularity for mid-phase issues |
| QA reads all memory on each invocation | O(n) reads per invocation; grows without bound; Staging List gives O(delta) |

---

## Related Notes

- [[ADR-009 Sorter Memory Routing]]
- [[ADR-002 Vault ACL Architecture]]
- [[REQ-003 QA AI]]
