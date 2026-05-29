# Orchestrator

**Type:** Thin Node.js state machine (no LLM inference)

## Role

Coordinates all agent invocations and handover transitions. Does not perform inference. Owns the run state machine and the filesystem-mediated handover protocol. The Orchestrator is stateless between runs -- all state lives in the vault and `/runs/{run_id}/`.

## State Machine

```
INIT --> INPUT_RUNNING --> INPUT_COMPLETE --> BUILD_RUNNING --> BUILD_COMPLETE
                                                                      |
                                                                 QA_RUNNING
                                                                      |
                                                                 QA_COMPLETE
                                                                      |
                                                                UAT_PACKAGED
                                                                      |
                                                            OWNER_UAT (pause)
                                                                      |
                                                         +------------+------------+
                                                         v                         v
                                                       PASS                      FAIL
                                                         |                         |
                                                         v                         v
                                                  PHASE_COMPLETE            QA_RUNNING (loop)
```

## Key Responsibilities

- Invokes agent adapters with the unified `runAgent()` interface
- Validates handover envelopes on read before invoking next adapter
- Enforces per-run cost caps; aborts at cap
- Retries adapter calls with exponential backoff; notifies Owner on stalls >5min
- Surfaces unified cost report per run from all adapter `costEstimate` returns
- Halts an agent after 3 ACL violations in one run
- Receives Owner PASS/FAIL signals; routes accordingly

## Adapter Interface

```javascript
async function runAgent({ handoverFilePath, runId, agentId, vaultRoot }) {
  // returns { reportFilePath, status, costEstimate }
}
```

## Related

- [[entities/input-ai|Input AI]], [[entities/build-ai|Build AI]], [[entities/qa-ai|QA AI]], [[entities/uat-create|UAT Create]]
- [[concepts/handover-protocol|Handover Protocol]]
- [[sources/adr-001|ADR-001]]
