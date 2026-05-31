# ADR-001A Input AI Provider Selection

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-001A
**Parent ADR:** ADR-001 (Multi-Provider Agent Federation)
**Status:** ACCEPTED
**Date:** 2026-05-27
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Authors:** Joseph Childree
**Affected Layers:** Agents, Adapters, Orchestration

---

## Context

ADR-001 deferred Input AI provider selection to Phase 03 kickoff, naming three candidates: Gemini (Google), a Siri-class assistant (Apple), and a placeholder ("OpenClaw"). This sub-ADR locks the provider choice.

Input AI is the only agent that interacts directly with the user. It gathers and refines requirements, performs web searches for subject-matter references, accepts uploaded files, and produces the handover envelope for Build AI. It does not write code. Provider selection is driven by these requirements.

Siri-class assistants have no public developer API and cannot be invoked programmatically in a terminal loop. That disqualifies the Siri-class candidate unless Apple ships a developer API before Phase 03 kickoff. "OpenClaw" was a placeholder; no concrete candidate was identified.

---

## Decision

**Input AI provider: Gemini (Google)**

| Aspect | Decision |
|--------|----------|
| Provider | Gemini (Google) |
| Model version | Not locked -- specified in adapter config (`/src/adapters/gemini.js`), overridable per run |
| Interaction model | Terminal loop; orchestrator controls session, enforces phase gates, triggers handover |
| Web search | Gemini native Google Search grounding (primary); injected tool via Gemini tool-use API (fallback if grounding unavailable) |
| Conversation state | Gemini native multi-turn chat session; periodic summary compression to bound context growth |
| File uploads | Gemini Files API for binary and rich formats (PDF, images); vault-read for Markdown and text files already in `/vault/{project-slug}/` |
| Cost estimation | Adapter accumulates `input_tokens + output_tokens` from Gemini API usage metadata per call; returns USD estimate in `costEstimate` field |
| Compression tier | `lite` per ADR-005 |

### Why Gemini Over Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Siri-class (Apple) | No public developer API; cannot be invoked in an orchestrator-controlled terminal loop |
| "OpenClaw" placeholder | No concrete provider identified; name was a placeholder only |
| OpenAI | QA AI already runs on OpenAI -- ADR-001 requires distinct providers per lane for review independence |
| Anthropic (Claude) | Build AI already runs on Claude -- same independence constraint |

### Adapter Interface

The Gemini adapter implements the standard ADR-001 adapter interface:

```javascript
async function runAgent({
  handoverFilePath,
  runId,
  agentId,       // "input-ai"
  vaultRoot,
}) {
  // 1. Load permitted_languages from project.yaml (ADR-008)
  // 2. Initialize Gemini chat session
  // 3. Run terminal I/O loop until requirements complete
  // 4. Compress session history periodically to bound context cost
  // 5. Write handover envelope to /vault/{project-slug}/handover/
  // 6. Return { reportFilePath, status, costEstimate }
}
```

### Conversation State Management

The orchestrator does not store raw conversation history. The Gemini adapter holds the active session reference. On each summary compression cycle, Input AI produces a compressed summary that replaces the raw turn history in the session context. Compression interval is set in adapter config.

### File Upload Handling

When the user places files in the orchestrator's watched upload directory:

1. Adapter checks file type
2. Binary or rich formats (PDF, DOCX, images): uploaded via Gemini Files API; file reference injected into session
3. Text and Markdown files: read directly from vault path; content injected as prompt context
4. Gemini Files API references expire after 48 hours; adapter re-uploads if a reference returns 404

### Provider-Contingent Capabilities

ADR-001's "provider swap is a single adapter rewrite" promise holds for the adapter interface, not for behavior. Three capabilities in this decision are Gemini-native and degrade on a provider swap:

| Capability | Gemini-native form | Degradation on swap |
|------------|--------------------|---------------------|
| Web search | Google Search grounding | Falls back to the ADR-007 injected search tool |
| File uploads | Gemini Files API (48h TTL) | Falls back to vault-read; binary/rich handling must be rebuilt in the new adapter |
| Conversation state | Server-side chat session | New adapter must hold history itself and redo summary compression |

Swapping Input AI's provider is accepted as non-free: the adapter interface stays stable, but search quality, file handling, and session management change. This is an accepted cost, not a regression -- recorded here so a future swap is not surprised by it.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Native Google Search grounding satisfies web search requirement without custom tooling | Adds a third API key and billing account (Gemini) |
| Gemini Files API handles uploaded PDFs and images natively | Session compression adds adapter complexity |
| Gemini chat API manages multi-turn state server-side | File re-upload on TTL expiry requires adapter error handling |
| Provider swap remains a single adapter-interface rewrite (ADR-001 guarantee); see Provider-Contingent Capabilities for behavior caveats | |

---

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 03 P0 acceptance criterion, verified at Phase 03 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Provider locked (Gemini), interaction model, search/file/state handling, and compression tier recorded and internally consistent.

### Wire Proof (Phase 03 P0)

1. Gemini adapter scaffolded at `/src/adapters/gemini.js`, replacing the no-op stub from ADR-001.
2. Adapter logs `costEstimate` from live Gemini API usage metadata in at least one successful test run (proof-of-wire).

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| Gemini API rate limits stall long requirements sessions | Exponential backoff per adapter (ADR-001 pattern); stalls >5min trigger Owner notification |
| Gemini Files API TTL expires mid-session (files auto-delete after 48h) | Adapter re-uploads on 404; vault-read fallback for text files |
| Model version deprecation between Phase 01 and Phase 03 kickoff | Model pinned in adapter config, not ADR; config updated independently of ADR amendment |

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation -- parent ADR; defines adapter interface and provider assignment table
- **ADR-003:** Handover Protocol -- defines the envelope Input AI produces
- **ADR-005:** Caveman Compression Policy per Agent -- assigns `lite` tier to Input AI
- **ADR-007:** Web Search Policy -- grounding fallback and Input AI Tier 2 minimum
- **ADR-008:** Language Scope Discipline -- Input AI enforces `permitted_languages` ceiling before writing envelope
- **ADR-009:** Sorter Memory Routing -- routes all Input AI memory writes

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
