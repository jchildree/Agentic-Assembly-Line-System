# AAL Orchestrator State Machine

The Node.js orchestrator owns the run state machine. It does not perform inference. It coordinates three provider-specific adapters through filesystem handovers.

## States

```text
INIT
  |
  v
INPUT_RUNNING --> INPUT_COMPLETE --> BUILD_RUNNING --> BUILD_COMPLETE
                       ^                                     |
                       |                                     v
                       |                               QA_RUNNING
                       |                                     |
                       |         (QA returns to Input)       v
                       +-------------------------------- QA_COMPLETE
                                                              |
                                                              v
                                                       UAT_PACKAGED
                                                              |
                                                              v
                                                       OWNER_UAT (pause)
                                                              |
                                          +-------------------+-------------------+
                                          v                                       v
                                        PASS                                    FAIL
                                          |                                       |
                                          v                                       v
                                   PHASE_COMPLETE                          INPUT_RUNNING
```

## Abort and Resume

Any `*_RUNNING` state can transition to `ABORTED` when the orchestrator detects a terminal fault at an agent boundary: the cumulative cost cap is breached (ADR-001 Cost Cap and Abort), or an adapter returns `ERROR` after the retry budget is exhausted (30 min or 6 retries).

```text
{any}_RUNNING --(cost-cap breach | adapter ERROR)--> ABORTED
ABORTED --(Owner raises cap / provider recovers)--> resume at last good envelope
```

`ABORTED` is a terminal-but-resumable state. The orchestrator writes a checkpoint (last good envelope plus cumulative cost) and notifies the Owner. The Owner resumes from the checkpoint; there is no full restart. Adapter `status` is the four-value enum `OK`/`BLOCKED`/`RETRYABLE`/`ERROR` defined in ADR-001.

## Orchestrator Responsibilities

- Owns the run state machine, including the `ABORTED` terminal/resume path
- Sets `AAL_AGENT_ID` env var before each adapter invocation
- Validates handover envelope on read before invoking next adapter
- Surfaces unified cost report per run
- Halts an agent after 3 ACL violations in one run
- Notifies Owner on stalls >5 min

## What the Orchestrator Does NOT Do

- No inference
- No cross-provider in-process state
- No provider-specific logic (that lives in adapters)

## Adapter Interface

```javascript
async function runAgent({ handoverFilePath, runId, agentId, vaultRoot }) {
  // returns { reportFilePath, status, costEstimate }
}
```

All adapters export this same shape. Provider details are internal to each adapter.

## Cost Reporting

- Each adapter owns its own backoff, retry, and cost meter
- Orchestrator aggregates to unified cost report per run at `/runs/{run_id}/cost-report.json`
- Daily rollup at `/runs/_daily-cost.json`

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[AAL Vault Folder Layout]]
