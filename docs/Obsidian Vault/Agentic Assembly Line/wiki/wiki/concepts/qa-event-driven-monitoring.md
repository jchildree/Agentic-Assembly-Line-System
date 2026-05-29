# QA Event-Driven Monitoring

**Governed by:** [[sources/adr-011|ADR-011]]

## Core Rule

QA AI is not persistent. The orchestrator invokes it only when a Report Event fires. Between invocations, the Sorter maintains the QA Staging List so QA reads only the delta since its last Checkpoint.

## Report Events

| Event | Producing Agent |
|-------|----------------|
| Q&A Report written | Build AI |
| Question Report written | Build AI |
| Build Completion Report written | Build AI |
| Phase Status Report written | QA subagent |

UAT Report does not trigger QA self-invocation.

## Invocation Steps

1. Read `pending-review.md` from last Checkpoint
2. Review new items against requirements and build state
3. Produce output (report, questions, or no-op)
4. Write new Checkpoint marker
5. Release control to orchestrator

## Why Not Persistent

A persistent QA session burns tokens and holds a provider API connection for the full Input + Build duration (minutes to hours). Event-driven gives equivalent awareness at a fraction of the cost -- QA reads only the Staging List delta on each invocation.

## Staging List Flow

```
Input/Build writes -> Sorter routes -> appends to pending-review.md
                                              |
Report Event fires -> Orchestrator invokes QA -> reads delta -> checkpoints -> acts
```

QA reads O(delta) per invocation, not O(all memory).

## Related

- [[entities/qa-ai|QA AI]]
- [[entities/sorter|Sorter]]
- [[concepts/memory-architecture|Memory Architecture]]
- [[sources/adr-011|ADR-011]]
