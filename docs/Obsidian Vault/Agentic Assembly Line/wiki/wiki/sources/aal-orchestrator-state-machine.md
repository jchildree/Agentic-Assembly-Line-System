# AAL Orchestrator State Machine

**Source:** `AAL Orchestrator State Machine.md` in vault

## Summary

The Node.js orchestrator owns a six-transition run state machine. Does not perform inference. Coordinates three provider-specific adapters through filesystem handovers. Stateless between runs -- all state lives in vault and `/runs/{run_id}/`.

## State Diagram

```
INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE
                               ^                                   |
                               |                              QA_RUNNING
                               |    (QA returns to Input)         |
                               +----------------------------- QA_COMPLETE
                                                                   |
                                                            UAT_PACKAGED
                                                                   |
                                                          OWNER_UAT (pause)
                                                                   |
                                              +--------------------+--------------------+
                                              v                                         v
                                            PASS                                      FAIL
                                              |                                         |
                                              v                                         v
                                       PHASE_COMPLETE                           INPUT_RUNNING
```

## Key Responsibilities

- Sets `AAL_AGENT_ID` env var before each adapter invocation
- Validates handover envelope on read before invoking next adapter
- Halts agent after 3 ACL violations in one run
- Notifies Owner on stalls >5 min
- Aggregates unified cost report at `/runs/{run_id}/cost-report.json`
- Daily rollup at `/runs/_daily-cost.json`

## What the Orchestrator Does Not Do

- No inference
- No cross-provider in-process state
- No provider-specific logic (lives in adapters)

## Related

- [[entities/orchestrator|Orchestrator]]
- [[sources/adr-001|ADR-001]]
- [[sources/adr-003|ADR-003]]


[[adr-001]]

[[adr-003]]

[[adr-004]]

[[adr-001a]]

[[adr-005]]

[[adr-006]]

[[adr-007]]

[[adr-009]]

[[req-003]]

[[req-004]]

[[adr-008]]