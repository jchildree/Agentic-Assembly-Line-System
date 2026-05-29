# ADR-001 Multi-Provider Agent Federation

**Status:** PROPOSED
**Date:** 2026-05-25
**Affected Layers:** Orchestration · Agents · Memory · CI

## Decision

AAL ships a thin Node.js orchestrator that invokes provider-specific agent adapters. Each agent runs in its own provider. The orchestrator owns the state machine and filesystem-mediated handover protocol. It does not perform inference.

## Provider Assignment (v1.0)

| Lane | Provider | Locked? |
|------|----------|---------|
| Input AI | TBD | No -- ADR-001A at Phase 03 kickoff |
| Build AI | Claude Code SDK/CLI | Yes |
| QA AI | OpenAI API | Yes |

## Why Not Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| One Claude session, three subagents | Defeats independence -- shared model voice |
| One provider, three system prompts | Prompt-only boundaries leak context |
| Temporal / n8n workflow engine | Overkill for v1.0 -- six-transition state machine |
| MCP server federation | Not every provider speaks MCP yet; deferred to v2.0 |

## Adapter Interface

```javascript
async function runAgent({ handoverFilePath, runId, agentId, vaultRoot }) {
  // 1. Read + validate handover envelope (ADR-003 schema)
  // 2. Invoke provider client with handover content
  // 3. Write result to /handover/ as next envelope
  // 4. Return { reportFilePath, status, costEstimate }
}
```

## Key Trade-offs Accepted

- Three API keys, three billing accounts, three rate-limit policies
- No native cross-provider tool-use; handover is files only
- Higher latency floor (file I/O between every stage)
- Cost monitoring is multi-vendor (unified cost report needed)

## Risks Introduced

| Risk | Mitigation |
|------|-----------|
| Cost overrun | Per-run cost cap; orchestrator aborts at cap |
| Rate-limit cascade | Exponential backoff per adapter; stalls > 5min → Owner notification |
| Provider API drift | Pinned SDK versions; integration tests on minor bumps |
| Credential leak | Env-only credentials; pre-commit hook scans for accidental commits |

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[AAL Orchestrator State Machine]]
