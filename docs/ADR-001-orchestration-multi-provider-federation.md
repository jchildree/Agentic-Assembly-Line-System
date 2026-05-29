# ADR-001: Multi-Provider Agent Federation

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-001
**Status:** PROPOSED
**Date:** 2026-05-25
**Authors:** Joseph Childree
**Affected Layers:** Orchestration, Agents, Memory, CI

---

## Context

The Agentic Assembly Line runs three specialist agents in one UI (Input, Build, QA) plus a UAT packaging stage. The Owner has directed that each agent runs on a **different model provider**, not as in-session subagents of one Claude session. The intent is:

- **Defense in depth on review.** A QA agent on a different provider than Build cannot be biased by shared model voice, training, or in-session context.
- **Best-tool-per-lane.** Each lane picks the provider best suited (Build -> Claude Code; QA -> OpenAI; Input -> TBD).
- **No single-vendor lock-in** on the lane that catches mistakes.

The naive implementation -- three sessions in three browser tabs -- breaks down immediately: no shared state, no handover protocol, no enforcement of phase rules, no audit trail. We need an orchestration layer that does not run inference itself but choreographs three provider-specific agent processes against the shared vault.

---

## Decision

**Primary Decision:** AAL ships a thin Node.js orchestrator that invokes provider-specific agent adapters. Each agent runs in its own provider; the orchestrator owns the state machine and the filesystem-mediated handover protocol.

| Aspect | Details |
|--------|---------|
| **Orchestrator** | Node.js process. Owns the run state machine (Input -> Build -> QA -> UAT -> loop). Does not perform inference. |
| **Agent invocation** | One adapter per provider behind a unified interface: `runAgent(handoverFile) -> reportFile`. |
| **Provider assignment (v1.0)** | Input AI -> **TBD** (pick deferred to ADR-001A at Phase 03 kickoff). Build AI -> **Claude (Claude Code SDK / CLI)**. QA AI -> **OpenAI API**. |
| **State of record** | The shared Obsidian vault + `/runs/{run_id}/` directory. Orchestrator is stateless between runs. |
| **Handover transport** | Filesystem-only. Markdown files with strict YAML frontmatter (see ADR-003). No in-process state crosses providers. |
| **Credentials** | Environment variables per provider. Never stored in the vault. Never committed. |
| **Rate limit / cost** | Each adapter owns its own backoff, retry, and cost-meter. Orchestrator surfaces a unified cost report per run. |
| **Trade-off accepted** | More moving parts (three API clients, three credential sets, three rate-limit policies) in exchange for review independence and lane-appropriate tooling. |

### Why This Over Alternatives

- **vs. one Claude Code session with three subagents:** Defeats the Owner's directive. QA would share model voice with Build.
- **vs. one provider, three system prompts:** Same problem. Plus prompt-only "agent" boundaries are weak -- they leak context.
- **vs. external workflow engine (Temporal, n8n, etc.):** Overkill for v1.0. AAL's state machine is small (six transitions). Node + filesystem is sufficient and stays inside the existing AAL tool stack.
- **vs. MCP server federation:** Considered. Viable for v2.0. Rejected for v1.0 because not every target provider speaks MCP yet, and we would be writing the MCP server ourselves.

---

## Consequences

| Positive | Negative |
|----------|----------|
| QA reviews are genuinely independent of Build authorship | Three sets of API keys, billing, and rate-limit ceilings to manage |
| Each lane uses the best model for its job | No native cross-provider tool-use semantics -- handover is files only |
| Provider swap = one adapter rewrite, not a system rewrite | Cost monitoring is multi-vendor (need a unified cost report) |
| Filesystem handover is debuggable, versionable, replayable | Latency floor is higher (file I/O between every stage) |
| New provider integration is a localized change | Cross-provider rate-limit cascades possible -- needs backoff coordination |

---

## Implementation Notes

### Folder Layout

```
/src/
  /orchestrator/         <- state machine, phase gate, run controller
    state-machine.js
    run-controller.js
    cost-reporter.js
  /adapters/
    claude.js            <- Build AI adapter
    openai.js            <- QA AI adapter
    input-provider.js    <- Stub until ADR-001A
    _base.js             <- Shared adapter interface
  /validators/
    handover-schema.js   <- Validates ADR-003 envelope
/runs/
  /{run_id}/
    {agent}-{phase}-{timestamp}.log
    cost-report.json
/hooks/
  vault-acl.js           <- See ADR-002
```

### Adapter Interface (one for every provider)

```javascript
// All adapters export this shape -- provider-neutral by design.
async function runAgent({
  handoverFilePath,    // path to the inbound handover envelope
  runId,               // run identifier from orchestrator
  agentId,             // "input-ai" | "build-ai" | "qa-ai"
  vaultRoot,           // absolute path to vault root
}) {
  // 1. Read handover envelope and validate against ADR-003 schema
  // 2. Invoke the provider's client with handover content as input
  // 3. Write resulting agent report to /handover/ as the next envelope
  // 4. Return { reportFilePath, status, costEstimate }
}
```

### State Machine

```
INIT --> INPUT_RUNNING --> INPUT_COMPLETE --> BUILD_RUNNING --> BUILD_COMPLETE
                                 ^                                     |
                                 |                                     v
                                 |                               QA_RUNNING
                                 |                                     |
                                 |       (QA returns to Input)         v
                                 +-------------------------------- QA_COMPLETE
                                                                        |
                                                                        v
                                                                 UAT_PACKAGED
                                                                        |
                                                                        v
                                                             OWNER_UAT (pause)
                                                                        |
                                                             +----------+----------+
                                                             v                     v
                                                           PASS                  FAIL
                                                             |                     |
                                                             v                     v
                                                      PHASE_COMPLETE         INPUT_RUNNING
```

### Provider-Specific Notes (v1.0)

- **Build AI / Claude:** Invoked via Claude Code SDK or local Claude Code CLI in scripted mode. Caveman compression applied per ADR-005 (forthcoming).
- **QA AI / OpenAI:** Invoked via OpenAI API. Specific model selection lives in `/runs/{run_id}/qa-config.json`, defaulting to the most-capable reasoning model available at run time.
- **Input AI / TBD:** Adapter file scaffolded as a no-op stub. ADR-001A locks the provider choice. Acceptable candidates currently named by Owner: Gemini, Siri-class assistant, or another open option ("OpenClaw" placeholder).

### Audit and Observability

- Every adapter invocation logs request, response, token counts, and cost to `/runs/{run_id}/{agent}.log`.
- Vault writes are gated by the ACL hook (ADR-002) -- violations surface in `/logs/acl-violations.log`.
- Cost reports aggregated daily to `/runs/_daily-cost.json`.

### Testing

- Unit tests per adapter using recorded fixtures (no live API in CI).
- Integration test: a "no-op" run that exercises the full state machine with mock adapters.
- Live smoke test: one end-to-end run per provider per release, recorded for replay.

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| Cost overrun across three vendors | Per-run cost cap, surfaced before each agent invocation. Orchestrator aborts at cap. |
| Rate-limit cascade (one provider slow -> blocks pipeline) | Each adapter retries with exponential backoff; orchestrator surfaces stalls > 5min for Owner notification. |
| Provider API drift between releases | Pinned SDK versions per adapter; integration tests in CI on minor-version bumps. |
| Cross-provider authentication leaks | Credentials in environment only. Pre-commit hook scans for accidental commits of keys. |

These are appended to the master Risk Register in the Proposal Plan (R-12 through R-15 in v1.1).

---

## Related ADRs

- **ADR-002:** Memory Architecture -- Single Vault with ACL Hook (the substrate this orchestration writes against)
- **ADR-003:** Handover Protocol -- Provider-Neutral Markdown Envelope (the contract between adapters)
- **ADR-004:** Phase Registry Binding and Governance (the lifecycle gates the orchestrator enforces)
- **ADR-009:** Sorter Memory Routing (routes all vault writes produced by agent adapters)
- **ADR-010:** Demand-Driven Build Scaffolding (governs how Build AI creates artifacts during a run)
- **ADR-011:** QA Event-Driven Monitoring (governs how QA AI is invoked between stages)
- **ADR-001A (planned):** Input AI Provider Selection -- drafted at Phase 03 kickoff

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
