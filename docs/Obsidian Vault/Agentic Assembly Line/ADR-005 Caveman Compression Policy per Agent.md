# ADR-005 Caveman Compression Policy per Agent

**Status:** ACCEPTED
**Date:** 2026-05-27
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Agents, Adapters, Observability

## Decision

AAL adopts a provider-neutral output compression policy. Each LLM inference agent runs at an assigned intensity tier. Each adapter implements the tier using whatever mechanism its provider supports.

### Scope

All LLM inference agents (Input AI, Build AI, QA AI, future lanes). The Node.js orchestrator is excluded -- no inference. Wenyan variants are explicitly out of scope.

### Tier Definitions

| Tier | Behavior |
|------|----------|
| `lite` | Drop filler, pleasantries, hedging. Articles and full sentences retained. |
| `full` | Drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. |
| `ultra` | Maximum compression. Telegraphic constructs. Internal/machine-facing output only. |

### Agent Tier Assignment

| Agent | Provider | Tier |
|-------|----------|------|
| Build AI | Claude Code SDK/CLI | `ultra` |
| QA AI | OpenAI API | `full` |
| Input AI | Gemini (Google) | `lite` |

### Enforcement

Hard-coded per adapter. Tier change requires ADR-005 amendment with Owner sign-off.

### Default Tier for Future Agents

- User-facing: `lite`
- Sparingly user-facing or multi-agent-facing: `full`

### Override Conditions

Always uncompressed:

1. Handover envelope fields (ADR-003 schema)
2. Owner-facing notifications (cost cap, rate-limit stall)
3. Error and exception output to orchestrator
4. Owner-facing reports

Capped at `lite` (never `full` or `ultra`, regardless of the agent's assigned tier):

5. Inter-agent Artifacts -- Q&A Report, Question Report, and any Recognized Artifact Type (ADR-003) that crosses an agent boundary. Their purpose is cross-agent comprehension; `full`/`ultra` reintroduce the ambiguity ADR-003 exists to prevent.

### Observability

Every adapter invocation emits to `/runs/{run_id}/cost-report.json`:

```json
{
  "agent": "build-ai",
  "tier": "ultra",
  "input_tokens": 1240,
  "output_tokens": 312,
  "run_id": "run-2026-05-27-001"
}
```

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 04 P0 acceptance criterion, verified at Phase 04 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Tier definitions, agent assignments, override conditions, and observability shape recorded and internally consistent.

### Wire Proof (Phase 04 P0)

1. Build AI adapter logs all four token fields in at least one successful test run.

## Risks

| Risk | Mitigation |
|------|------------|
| `ultra` drops critical Build AI output | Overrides cover errors, envelopes, owner reports. Adapter tests assert token fields present and non-zero. |
| Provider API change breaks compression injection | Pinned SDK versions (ADR-001). Tier re-validated on minor-version bumps. |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
