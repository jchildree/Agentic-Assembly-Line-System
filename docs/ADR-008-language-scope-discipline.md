# ADR-008: Language Scope Discipline

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-008
**Status:** PROPOSED
**Date:** 2026-05-27
**Authors:** Joseph Childree
**Affected Layers:** Agents, Adapters, Orchestration, CI

---

## Context

The ADR-003 handover envelope includes a `languages_declared` payload field. Without a policy governing that field, Input AI can declare arbitrary languages, Build AI can silently exceed declared scope, and the Owner has no mechanism to constrain what gets built. Language scope creep is a silent failure mode: the assembly line produces output the Owner did not sanction.

This ADR defines what `languages_declared` contains, who sets it, how it is enforced, and what Build AI must do when it encounters a task outside declared scope.

---

## Decision

### Scope of `languages_declared`

`languages_declared` is a list of programming language names (e.g., `["JavaScript", "TypeScript"]`). It is a hard boundary -- Build AI must not produce code in any language absent from this list.

Framework selection is advisory only. Input AI may include framework hints in the handover body as free-form Markdown. Build AI reads these as context, not constraints. Structured framework policy is deferred to a future Build AI prompt design ADR.

### Permitted Language Ceiling

The Owner defines a `permitted_languages` list in `/vault/{project-slug}/project.yaml`. This is the ceiling for all runs in that project.

Input AI may declare any subset of `permitted_languages` in a given run's envelope. Input AI cannot declare a language the Owner has not pre-approved.

If `permitted_languages` is absent or empty, no language ceiling applies for that project. Build AI may use any language; Input AI may declare any language.

### Empty or Absent `languages_declared`

If `languages_declared` is empty or absent in the envelope, the run is unconstrained -- Build AI may use any language within the Owner's `permitted_languages` ceiling. This is a valid state, not a validation failure.

### Out-of-Scope Response

When Build AI encounters a task requiring a language not present in `languages_declared`, it must:

1. Write a new handover with `status: BLOCKED`
2. Add an entry to `blockers` naming the out-of-scope language
3. Return the handover to the orchestrator

Build AI must not attempt the task and must not log a warning in `open_questions` in lieu of blocking.

### Recovery Paths

Two valid recovery paths exist after a BLOCKED handover due to language scope:

1. **Owner expands ceiling:** Owner adds the language to `permitted_languages` in `project.yaml`. Orchestrator re-runs from the Input AI stage.
2. **Input AI re-scope:** Orchestrator returns the handover to Input AI to re-declare scope using only languages already in `permitted_languages`. Used when Input AI over-specified.

### Enforcement Layers

Language scope is enforced at three points, consistent with ADR-003's defense-in-depth pipeline:

| Layer | Check | Failure Mode |
|-------|-------|-------------|
| Input AI adapter (write) | `languages_declared` subset of `permitted_languages` | Envelope rejected before vault write |
| Orchestrator (read) | `languages_declared` subset of `permitted_languages` | Run aborted before Build AI invocation |
| CI (`validate-handover.yml`) | Same check against project config | PR blocked on schema or scope violation |

### Framework Hints

Framework selection is out of scope for this ADR. Defer to a future Build AI prompt design ADR.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Owner has explicit control over what languages enter the project | Requires `project.yaml` to exist per project (low overhead) |
| Scope violations surface at Input AI write time, not after Build AI runs | Input AI must read `permitted_languages` before producing an envelope |
| Two recovery paths handle both Owner under-spec and Input AI over-spec | |
| Consistent with ADR-003 validation pipeline -- no new infrastructure | |

---

## Exit Criteria for ACCEPTED

1. Owner sign-off via CODEOWNERS
2. `project.yaml` schema updated to include `permitted_languages` as an optional field, validated in CI
3. Input AI adapter enforces ceiling check and logs result in at least one successful test run (proof-of-wire)

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| Input AI declares a language it cannot fully scope (e.g., lists "Rust" when JavaScript suffices) | Recovery path 2 -- orchestrator returns to Input AI to re-scope before wasting a Build AI invocation |
| `permitted_languages` ceiling drifts out of sync with actual project needs over time | git history tracks all `project.yaml` changes; Owner controls the file |

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation -- defines the adapter interface this policy extends
- **ADR-003:** Handover Protocol -- defines `languages_declared` as a payload field and the 4-layer validation pipeline
- **ADR-004:** Phase Registry Governance -- governs amendment and ratification process
- **ADR-005:** Caveman Compression Policy per Agent -- co-gates Phase 04 with this ADR

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
