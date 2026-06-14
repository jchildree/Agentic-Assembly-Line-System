# ADR-019 Module Interface Contracts and Error Hierarchy

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-019
**Status:** ACCEPTED
**Ratified:** 2026-06-14 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-14
**Authors:** Joseph Childree
**Affected Layers:** Adapters - Orchestration - Tests

---

## Context

Phase 07 integration work revealed five modules with shallow or informal contracts:

- `orchestrator/telemetry.js` -- a large switch block; adding a new event requires editing the dispatcher body
- Chat interface -- no formal contract; adapters return ad-hoc objects with inconsistent shapes
- `orchestrator/signal-extractor.js` -- returns `{}` on parse failure instead of throwing; callers cannot distinguish "signal not found" from "signal malformed"
- `orchestrator/staging-list.js` -- owns two unrelated concerns: artifact logging and QA staging cursor; both are used independently but neither has a clean seam
- `orchestrator/index.js` -- owns cost tracking, cap enforcement, and snapshot/resume inline; extraction is blocked only by lack of named contracts

Each gap is individually small but collectively they make the orchestrator brittle: silent failures pass silently, callers cannot distinguish error types, and new events require risky in-place edits.

ADR-009 specified a Sorter routing layer that was never implemented; `sorter.js` was deleted in Phase 07 as dead code. The staging-list split in this ADR supersedes the staging-list concern from ADR-009 without changing the vault ACL or handover contracts.

---

## Decision

### 1. Telemetry Handler Map

`orchestrator/telemetry.js` is refactored into a dispatcher-only module. Each event type maps to a named handler function. Adding a new event means adding one key-value pair to the handler map, not editing the dispatcher body.

### 2. Chat Interface Contract

A `Chat` interface is defined in `adapters/chat-interface.js`:

```
{ sendMessage(content: string): Promise<{ response: { text(): string, usageMetadata: object } }>,
  compress?(summaryText: string): void }
```

A `validateChatInterface(chat)` export throws `TypeError` if the object does not satisfy the contract. Every adapter that constructs a chat object calls `validateChatInterface` before returning it.

### 3. Signal Error Hierarchy

`orchestrator/signal-extractor.js` exports two typed error classes:

- `SignalNotFoundError` -- no signal token found in the output
- `SignalParseError` -- signal token found but JSON is malformed

Both extend `Error`. Callers catch by type. Returning `{}` on failure is removed.

### 4. Staging List Split

`orchestrator/staging-list.js` is deleted and replaced by two focused modules:

- `orchestrator/artifact-log.js` -- owns `appendEntry(vaultRoot, projectSlug, entry)` only
- `orchestrator/qa-staging-cursor.js` -- owns `readDelta(path)` and `writeCheckpoint(path, cursor)` only

Both are independently testable with no cross-dependency.

### 5. Orchestrator Index Extraction

Two helpers extracted from `orchestrator/index.js`:

- `orchestrator/cost-gate.js` -- wraps cost tracking and cap enforcement; exports `CostGate` class
- `orchestrator/run-recovery.js` -- wraps snapshot read/write; exports `saveFailure` and `loadSnapshot`

`orchestrator/index.js` imports these and delegates; inline logic removed.

---

## Why These Five and Not Others

All five have the same pattern: a module doing more than one thing, or failing silently when it should fail loudly. Other modules (adapters, handover-producer, vault-acl) were already cleaned up in Phase 07. These five are the remaining shallow seams identified by static analysis.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Signal parse errors surfaced explicitly; no more silent `{}` returns | Callers must update to catch typed errors |
| Adding a telemetry event is a one-line map entry | Handler map adds one level of indirection |
| Chat interface validated at construction, not at call site | Minor duplication of interface definition |
| staging-list split enables independent testing of artifact and cursor logic | Two files instead of one |
| CostGate and RunRecovery independently testable | Slightly more files in orchestrator/ |

---

## Migration

1. Telemetry handler map (no call-site changes needed -- same exported API)
2. Chat interface contract + validateChatInterface in each adapter
3. Signal extractor typed errors + loop catch-by-type updates
4. staging-list split + all call-site updates
5. CostGate + RunRecovery extraction + index.js update

Each step leaves the test suite green on commit.

---

## Related Notes

- [[ADR-009 Sorter Memory Routing]] -- staging-list concern superseded here; ACL and handover contracts unchanged
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[AAL Phase Registry]]
