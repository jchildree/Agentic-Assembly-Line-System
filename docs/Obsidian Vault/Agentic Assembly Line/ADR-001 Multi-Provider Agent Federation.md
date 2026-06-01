# ADR-001 Multi-Provider Agent Federation

**Status:** ACCEPTED -- architecture ratified. Secret-scan hook is a precondition for operational use (see Mitigations Pending).
**Date:** 2026-05-25
**Affected Layers:** Orchestration · Agents · Memory · CI

## Decision

AAL ships a thin Node.js orchestrator that invokes provider-specific agent adapters. Each agent runs in its own provider. The orchestrator owns the state machine and filesystem-mediated handover protocol. It does not perform inference.

## Provider Assignment (v1.0)

| Lane | Provider | Locked? |
|------|----------|---------|
| Input AI | Gemini (Google) | Yes -- ADR-001A (ACCEPTED 2026-05-31) |
| Build AI | Claude Code SDK | Yes |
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

## Adapter Return Status

`runAgent` returns `status` as a four-value execution enum, distinct from the ADR-003 envelope lifecycle status:

| `status` | Meaning | Orchestrator action |
|----------|---------|---------------------|
| `OK` | Agent ran; wrote a valid next envelope | Advance per state machine; the envelope status sets the route |
| `BLOCKED` | Agent ran but cannot proceed (missing info, failed Makeover) | Halt lane; route per envelope (BLOCKED/RETURNED); may notify Owner |
| `RETRYABLE` | Transient infra failure (5xx, rate limit, timeout) | Retry with exponential backoff per adapter |
| `ERROR` | Permanent failure (auth, malformed request, retries exhausted) | Abort lane; Owner notification |

A QA AI run that finds the build defective returns `OK` with envelope status `RETURNED` -- a clean execution routed back to Input AI. `BLOCKED`/`RETRYABLE`/`ERROR` are reserved for runs that could not complete.

## Cost Cap and Abort

A single per-run cumulative cap bounds total spend across all lanes (Input + Build + QA `costEstimate` summed). Per-lane caps are deferred to v2.0.

- **Check points:** before each `runAgent` invocation and before each RETRYABLE backoff retry. In-flight SDK calls are never killed; they return so `costEstimate` is captured. The cap is a soft ceiling that may overshoot by at most one agent-call.
- **On breach:** the orchestrator transitions to the `ABORTED` terminal state, writes a checkpoint (last good envelope + cumulative cost), and notifies the Owner.
- **Recovery:** the Owner raises the cap and resumes from the checkpoint, re-entering the state machine at the last envelope. No full restart.

This adds an `ABORTED` terminal state and a resume transition to the orchestrator state machine ([[AAL Orchestrator State Machine]]).

## Key Trade-offs Accepted

- Three API keys, three billing accounts, three rate-limit policies
- No native cross-provider tool-use; handover is files only
- Higher latency floor (file I/O between every stage)
- Cost monitoring is multi-vendor (unified cost report needed)

## Risks Introduced

| Risk | Mitigation |
|------|-----------|
| Cost overrun | Per-run cumulative cap, boundary-checked; breach -> `ABORTED` (resumable). See Cost Cap and Abort |
| Rate-limit cascade | Exponential backoff per adapter; 5-min stall -> Owner notification (informational); hard budget 30 min or 6 retries -> `ERROR` -> `ABORTED`, resume from checkpoint |
| Provider API drift | Pinned SDK versions. Integration tests on minor bumps: tracked, depends on CI (see Mitigations Pending) |
| Credential leak | Env-only credentials. Secret-scan pre-commit hook is a precondition (see Mitigations Pending) |

## Mitigations Pending

The architecture is ACCEPTED. The controls below are referenced above but not yet built; each is tracked separately.

- **Secret-scan pre-commit hook (precondition).** A gitleaks or trufflehog hook must scan commits for credentials before any provider API key enters the repo. Blocks operational use, not the architecture decision.
- **CI integration tests on SDK bumps (tracked).** Depends on a remote plus active CI; the repo has no git remote yet and `.github/workflows/skill-audit.yml.disabled` is inert. Not a blocker for this ADR.
- **Unified cross-provider cost report (tracked).** Aggregating per-adapter `costEstimate` (granularity, currency, storage) is a real trade-off; captured in a dedicated follow-up ADR, not inlined here.

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[AAL Orchestrator State Machine]]
