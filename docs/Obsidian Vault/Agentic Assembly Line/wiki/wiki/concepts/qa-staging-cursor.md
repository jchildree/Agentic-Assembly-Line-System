# QA Staging Cursor

**Module:** `orchestrator/qa-staging-cursor.js`
**Type:** Read-position tracker
**Introduced:** Phase 06 architecture deepening (split from staging-list)

## Purpose

Tracks QA AI's read position in the [[artifact-log]] using `[CHECKPOINT]` markers written directly into the log file. QA AI calls `readDelta` to get only entries appended since its last run, then calls `writeCheckpoint` after a completed review cycle.

## Interface

```js
readDelta(vaultRoot, projectSlug)   // returns string[]
writeCheckpoint(vaultRoot, projectSlug, runId)
```

- `readDelta` -- reads the artifact log, finds the last `[CHECKPOINT]` line, returns all `-` entries after it. Returns `[]` if the log does not exist.
- `writeCheckpoint` -- appends a checkpoint marker: `[CHECKPOINT] run={runId} at={ISO-8601}`.

## Checkpoint Protocol

Checkpoint markers are plain text lines in the artifact log:

```
[CHECKPOINT] run=run_20240101_abcd at=2024-01-01T12:00:00.000Z
```

The cursor finds the last such line and returns everything after it. This means:
- Multiple QA runs on the same project accumulate checkpoints in one file.
- A QA run that produces no delta (empty `readDelta`) writes a checkpoint anyway (idempotent advance).
- Checkpoints are never removed -- the file is append-only.

## Invariants

- Does not own the file path -- imports `pendingReviewPath` from `artifact-log`.
- `readDelta` never throws on missing file; returns `[]` (QA AI treats this as NO-OP).
- Only returns lines starting with `-`; checkpoint markers and blank lines are filtered out.

## Related

- [[artifact-log]] -- the file this cursor tracks
- [[entities/qa-ai]] -- the only caller of readDelta and writeCheckpoint
- [[ADR-011 QA Event-Driven Monitoring]] -- event model that triggers QA AI
