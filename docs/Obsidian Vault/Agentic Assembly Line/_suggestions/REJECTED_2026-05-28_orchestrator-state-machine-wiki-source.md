---
confidence: HIGH
source: docs/Obsidian Vault/Agentic Assembly Line/AAL Orchestrator State Machine.md
suggested: 2026-05-28
topic: wiki/sources/aal-orchestrator-state-machine
---

# Suggestion: Add Wiki Source Page for AAL Orchestrator State Machine

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/wiki/wiki/sources/aal-orchestrator-state-machine.md`:

```markdown
# AAL Orchestrator State Machine

**Source:** `AAL Orchestrator State Machine.md` in vault

## Summary

The Node.js orchestrator owns a six-transition run state machine. Does not perform inference. Coordinates three provider-specific adapters through filesystem handovers.

## States

INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE -> QA_RUNNING -> QA_COMPLETE -> UAT_PACKAGED -> OWNER_UAT (pause) -> PASS (PHASE_COMPLETE) or FAIL (INPUT_RUNNING loop)

## Key Responsibilities

- Sets `AAL_AGENT_ID` env var before each adapter invocation
- Validates handover envelope on read before invoking next adapter
- Surfaces unified cost report per run at `/runs/{run_id}/cost-report.json`
- Daily rollup at `/runs/_daily-cost.json`
- Halts agent after 3 ACL violations
- Notifies Owner on stalls >5 min

## Related

- entities/orchestrator
- sources/adr-001
- sources/adr-003
```

Also add to `wiki/wiki/index.md` under Sources:
`[[sources/aal-orchestrator-state-machine|AAL Orchestrator State Machine]] -- Six-transition run state machine; adapter interface; cost reporting`

## Why

The wiki has an `entities/orchestrator.md` page but no source summary for the vault document `AAL Orchestrator State Machine.md`. The state diagram and cost reporting details in that file are not captured in the entity page. HIGH confidence -- extracted directly from the vault file.
