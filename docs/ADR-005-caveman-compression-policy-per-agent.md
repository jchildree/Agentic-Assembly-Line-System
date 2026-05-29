# ADR-005: Caveman Compression Policy per Agent

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-005
**Status:** PROPOSED
**Date:** 2026-05-27
**Authors:** Joseph Childree
**Affected Layers:** Agents, Adapters, Observability

---

## Context

AAL runs three LLM inference agents (Input AI, Build AI, QA AI) across multiple providers. Each agent produces token output that costs money and consumes context window. Without a policy, each adapter author makes independent compression decisions, leading to inconsistent cost profiles and no measurable baseline.

The caveman compression skill (already part of the AAL Claude Code toolchain) provides three intensity tiers -- `lite`, `full`, `ultra` -- with well-defined semantics. These tiers are provider-agnostic in intent; each adapter implements them using whatever mechanism its provider supports (system prompt injection for OpenAI, native caveman mode for Claude Code).

This ADR establishes which agents run at which tier, how the policy is enforced, and when compression is suspended.

---

## Decision

### Scope

This policy applies to all LLM inference agents in AAL. The Node.js orchestrator is excluded (it performs no inference). Future lanes that add LLM inference are subject to this policy at their phase kickoff.

Wenyan compression variants (`wenyan-lite`, `wenyan-full`, `wenyan-ultra`) are explicitly out of scope. No adapter may use them.

### Tier Definitions

| Tier | Behavior |
|------|----------|
| `lite` | Drop filler, pleasantries, hedging. Articles and full sentences retained. Suitable for user-facing or precision-sensitive output. |
| `full` | Drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. Classic caveman. |
| `ultra` | Maximum compression. Single-word tokens, telegraphic constructs, zero filler. Internal/machine-facing output only. |

### Agent Tier Assignment

| Agent | Provider | Tier | Rationale |
|-------|----------|------|-----------|
| Build AI | Claude Code SDK/CLI | `ultra` | Pure internal work product; no human reads raw output; maximum cost reduction justified |
| QA AI | OpenAI API | `full` | Finding severity context must survive compression; `ultra` risks dropping discriminating detail |
| Input AI | TBD (ADR-001A) | `lite` | Closest to user-facing output; clarity outweighs token savings at intake |

### Enforcement

Each adapter hard-codes its assigned tier in its system prompt at initialization. Tier assignment is an architectural decision, not a runtime variable. Changing a tier requires an ADR-005 amendment with Owner sign-off via CODEOWNERS.

### Default Tier for Future Agents

When a new LLM agent lane is added before an explicit tier assignment is ratified:

- **User-facing agent:** default `lite`
- **Sparingly user-facing or multi-agent-facing agent:** default `full`

The default applies until the Owner ratifies an explicit tier via ADR amendment.

### Override Conditions

The following output contexts are always written uncompressed, regardless of the agent's assigned tier:

1. **Handover envelope fields** -- All fields governed by the ADR-003 YAML schema. Machine-parsed; compression risks schema violations.
2. **Owner-facing notifications** -- Cost cap alerts, rate-limit stall notifications, any orchestrator escalation to the Owner.
3. **Error and exception output** -- Any error, stack trace, or exception passed to the orchestrator or written to run logs.
4. **Owner-facing reports** -- Structured reports delivered to the Owner at phase gates or on demand.

### Observability

Every adapter invocation must emit the following fields to the run report (`/runs/{run_id}/cost-report.json`):

```json
{
  "agent": "build-ai",
  "tier": "ultra",
  "input_tokens": 1240,
  "output_tokens": 312,
  "run_id": "run-2026-05-27-001"
}
```

These fields augment the `costEstimate` return already required by ADR-001. No new infrastructure is required.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Consistent cost profiles across all LLM agents | Tier changes require ADR amendment -- deliberate friction by design |
| Token field logging gives measurable compression baseline | Adapter authors must implement compression per-provider (no shared hook) |
| Override conditions protect critical output from compression artifacts | `ultra` on Build AI requires thorough override coverage in adapter tests |
| Default tier rules prevent accidental high-compression on new user-facing lanes | |

---

## Exit Criteria for ACCEPTED

ADR-005 moves from PROPOSED to ACCEPTED when:

1. Owner sign-off via CODEOWNERS.
2. Build AI adapter (Claude Code) logs all four mandated token fields (`agent`, `tier`, `input_tokens`, `output_tokens`) in at least one successful test run.

QA AI and Input AI wire their tiers when their respective phases kick off. Full three-agent coverage is not required to unblock Phase 04.

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| `ultra` compression on Build AI drops critical output (bug missed, silent failure) | Override conditions cover errors, handover envelopes, and owner reports. Adapter tests must assert all four token fields are present and non-zero. |
| Provider API change breaks compression injection in an adapter | Pinned SDK versions per adapter (ADR-001). Compression tier re-validated on each minor-version bump in CI. |

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation -- defines the adapter interface this policy extends
- **ADR-003:** Handover Protocol -- defines the envelope fields that override compression
- **ADR-004:** Phase Registry Governance -- governs the amendment and ratification process
- **ADR-008 (planned):** Language Scope Discipline -- co-gates Phase 04 with this ADR

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
