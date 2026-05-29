# ADR-001A Input AI Provider Selection

**Status:** PROPOSED
**Date:** 2026-05-27
**Parent ADR:** ADR-001
**Affected Layers:** Agents, Adapters, Orchestration

## Decision

**Input AI provider: Gemini (Google)**

| Aspect | Decision |
|--------|----------|
| Provider | Gemini (Google) |
| Model version | Adapter config only -- not locked in ADR |
| Interaction model | Terminal loop; orchestrator controls session |
| Web search | Native Google Search grounding; injected tool as fallback |
| Conversation state | Gemini native session + periodic summary compression |
| File uploads | Gemini Files API (binary/rich); vault-read (Markdown/text) |
| Cost estimation | Adapter accumulates from Gemini API usage metadata per call |
| Compression tier | `lite` (ADR-005) |

### Why Not Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Siri-class (Apple) | No public developer API |
| "OpenClaw" placeholder | No concrete provider identified |
| OpenAI | QA AI lane already assigned -- review independence requires distinct providers |
| Anthropic (Claude) | Build AI lane already assigned -- same constraint |

### File Upload Handling

1. Binary or rich formats (PDF, DOCX, images): Gemini Files API; reference injected into session
2. Text and Markdown already in vault: read directly, injected as prompt context
3. Gemini Files API TTL is 48h; adapter re-uploads on 404

### Conversation State

Gemini chat API holds session state server-side. Orchestrator holds session reference only. Adapter runs periodic summary compression to replace raw turn history and bound context cost.

## Exit Criteria for ACCEPTED

1. Owner sign-off via CODEOWNERS
2. Gemini adapter scaffolded at `/src/adapters/gemini.js` (replaces ADR-001 no-op stub)
3. Adapter logs `costEstimate` from live Gemini API metadata in at least one successful test run

## Risks

| Risk | Mitigation |
|------|------------|
| Gemini API rate limits stall long requirements sessions | Exponential backoff; stalls >5min trigger Owner notification |
| Gemini Files API TTL expires mid-session | Adapter re-uploads on 404; vault-read fallback for text files |
| Model version deprecation before Phase 03 kickoff | Model pinned in adapter config, not ADR |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[ADR-005 Caveman Compression Policy per Agent]]
- [[ADR-008 Language Scope Discipline]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
