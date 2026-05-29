# Decision: Multi-Provider Heterogeneous Orchestration

**Decision ID:** DECISION-2026-05-25-orchestration-multi-provider
**Date:** 2026-05-25
**Recorded by:** Joseph Childree (PM / Validation Lead)
**Project:** Agentic Assembly Line (AAL)
**Type:** Operational (architectural intent → drives ADR-001)
**Status:** Recorded — encoded in ADR-001 (PROPOSED)
**Owner answer:** Each agent runs on a different provider. Build = Claude Code. QA = OpenAI. Input = TBD ("OpenClaw" placeholder pending Phase 03 kickoff).

---

## What Was Decided

The three AAL agents are heterogeneous across model providers:

- **Input AI:** Provider deferred — pick locks in **ADR-001A at Phase 03 kickoff**. Candidate set named by Owner: Gemini, Siri-class assistant, or another open option (placeholder "OpenClaw" indicating "to be selected").
- **Build AI:** Claude (via Claude Code SDK / CLI).
- **QA AI:** OpenAI API.

A thin Node.js orchestrator owns the state machine and coordinates the three providers through filesystem-mediated handovers. No in-process state crosses providers.

## Why This Differs From the Initial Proposal v1.0 Assumption

Proposal v1.0 assumed all three agents would be Claude Code subagents in a single session. That assumption was made explicit in §3.3 specifically so it could be challenged here. The Owner challenged it. The new architecture is meaningfully larger and stronger:

- QA cannot share model voice with Build — independence is genuine, not just prompt-deep.
- Each lane can pick the model best suited to its task.
- No single-vendor lock-in on the review lane.

## Consequences Folded Into the Project

- ADR-001 now governs a multi-provider federation rather than in-session subagents.
- ADR-003 (handover protocol) became more critical — files are the only inter-provider state.
- New risks added to the master register (R-12 through R-15): cost overrun, rate-limit cascade, provider API drift, credential leakage.
- Phase 01 deliverables grow: adapter scaffolding, orchestrator state machine, per-adapter cost meter.
- ADR-001A is now a planned sub-ADR, gated by the Phase 03 kickoff.

## Alternatives Considered

1. **One Claude Code session, three subagents.** Rejected by Owner — defeats independence goal.
2. **One provider with three system prompts.** Rejected — prompt-only boundaries leak context.
3. **External workflow engine (Temporal, n8n).** Considered, rejected for v1.0 as overkill.
4. **MCP server federation.** Considered, deferred to v2.0 (not every target provider speaks MCP yet).

## Related Artifacts

- `adr/ADR-001-orchestration-multi-provider-federation.md` — the architectural record.
- `adr/ADR-003-handover-provider-neutral-envelope.md` — the contract this orchestration runs on.
- `Project_Proposal_Plan_AAL_v1.1.md` — risk register and phase plan updated.

## Next Action

Owner ratifies ADR-001 (PROPOSED → ACCEPTED). Phase 01 exit moves closer.

---

**Signed:** Joseph Childree
