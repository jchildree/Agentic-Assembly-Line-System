# Artifact Log

**Module:** `orchestrator/artifact-log.js`
**Type:** Append-only log
**Introduced:** Phase 06 architecture deepening (split from staging-list)

## Purpose

Records artifacts produced during a run. Build AI appends entries as it produces files; Input AI appends the input handover path. QA AI reads the log via [[qa-staging-cursor]] to get the delta since its last checkpoint.

The log is a plain Markdown list file, not a database. Each entry is one `-` bullet with a timestamp prefix.

## Interface

```js
appendEntry(vaultRoot, projectSlug, entry)
pendingReviewPath(vaultRoot, projectSlug)
```

- `appendEntry` -- appends one timestamped line to the artifact log. Creates the file and parent directory if absent.
- `pendingReviewPath` -- returns the canonical path. Exported so `qa-staging-cursor` can locate the file without duplicating the path logic.

## File Location

```
{vault}/{project-slug}/memory/qa/pending-review.md
```

## Invariants

- Append-only -- no edits or deletes. The log grows for the lifetime of a project.
- Does not own checkpoint logic. The `[CHECKPOINT]` protocol belongs to [[qa-staging-cursor]].
- `pendingReviewPath` is the single source of truth for the file path; nothing else constructs it independently.

## Related

- [[qa-staging-cursor]] -- reads delta from this file; writes `[CHECKPOINT]` markers
- [[entities/qa-ai]] -- primary consumer of the artifact log
- [[entities/build-ai]] -- primary producer
