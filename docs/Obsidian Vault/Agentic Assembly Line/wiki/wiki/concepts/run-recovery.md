# Run Recovery

**Module:** `orchestrator/run-recovery.js`
**Type:** Failure snapshot facade
**Introduced:** Phase 06 architecture deepening

## Purpose

Provides a named facade over the raw `snapshot.js` file I/O for the orchestrator's failure and resume paths. The orchestrator calls `saveFailure` when a run stops (cost cap, ACL halt, blocked signal, provider error) and `loadSnapshot` when resuming via `--resume <run_id>`.

## Interface

```js
saveFailure(runsDir, runId, { state, envelopePath, costReport, reason })
loadSnapshot(runsDir, runId)  // returns snapshot object or throws
```

- `saveFailure` -- writes a Run Snapshot to `{runsDir}/{runId}/snapshot.json`. Guards null `costReport` -- uses `0` if absent.
- `loadSnapshot` -- reads and returns the snapshot. Throws `Error` with a human-readable message if absent; never returns null.

## File Location

```
runs/{run_id}/snapshot.json
```

`runs/` is gitignored. Created on first write; absent on a fresh clone.

## Snapshot Schema

```json
{
  "runId": "string",
  "state": "string",
  "envelopePath": "string",
  "totalCostUsd": 0.0,
  "reason": "string",
  "abortedAt": "ISO-8601"
}
```

`state` is the orchestrator FSM state name at failure time. `reason` is a human-readable stop description.

## Invariants

- `saveFailure` is the only path that writes snapshots -- no silent mid-agent writes.
- `loadSnapshot` throws on missing file; the orchestrator surfaces the error rather than silently restarting.
- Delegates all file I/O to `orchestrator/snapshot.js`; `run-recovery.js` owns naming and null-safety only.

## Related

- [[ADR-016 Run Snapshot and Resume Policy]] -- the policy this module implements
- [[cost-gate]] -- `costReport` from `CostGate.report()` is the source of `totalCostUsd`
- [[entities/orchestrator]] -- the only caller
