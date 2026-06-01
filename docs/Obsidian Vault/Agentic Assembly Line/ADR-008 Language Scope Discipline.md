# ADR-008 Language Scope Discipline

**Status:** ACCEPTED
**Date:** 2026-05-27
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Agents, Adapters, Orchestration, CI

## Decision

### Scope of `languages_declared`

Programming language names only (e.g., `["JavaScript", "TypeScript"]`). Hard boundary -- Build AI must not produce code in any absent language. Framework hints are advisory, written free-form in the handover body. Structured framework policy deferred to a future Build AI prompt design ADR.

### Implementation vs Ancillary Languages

The ceiling governs implementation languages only -- general-purpose languages that produce application logic. These are subject to `permitted_languages`; an undeclared implementation language forces BLOCKED.

Ancillary languages are exempt from the ceiling when subordinate to a declared implementation language: data-definition (SQL/DDL), markup (HTML/CSS), config (YAML/JSON/TOML), and ops (Dockerfile, shell). A SQL schema or YAML config for a declared-Python project is permitted without declaring SQL or YAML. ADR-010 Lazy Scaffolding requires this -- on-demand tables and config files would otherwise force a spurious BLOCKED.

Subordination clause: an ancillary language used as the primary deliverable or to carry application logic (e.g., a shell-script application) is an implementation language and must be declared. This closes the loophole of smuggling an application in as "config."

### Permitted Language Ceiling

Owner defines `permitted_languages` in `/vault/{project-slug}/project.yaml`. Input AI may declare any subset per run -- cannot exceed the ceiling.

If `permitted_languages` is absent or empty, no ceiling applies. Any language is permitted.

### Empty or Absent `languages_declared`

Valid state. Run is unconstrained within the Owner's ceiling. Not a validation failure.

### Out-of-Scope Response

Build AI must:

1. Write new handover with `status: BLOCKED`
2. Add entry to `blockers` naming the out-of-scope language
3. Return to orchestrator

Attempting the task or warning via `open_questions` is not permitted.

### Recovery Paths

1. **Owner expands ceiling** -- add language to `permitted_languages` in `project.yaml`, re-run from Input AI
2. **Input AI re-scope** -- orchestrator returns handover to Input AI to re-declare within current ceiling

### Enforcement Layers

| Layer | Check | Failure Mode |
|-------|-------|-------------|
| Input AI adapter (write) | `languages_declared` subset of `permitted_languages` | Envelope rejected before vault write |
| Orchestrator (read) | Same check | Run aborted before Build AI invocation |
| CI (`validate-handover.yml`) | Same check against project config | PR blocked |

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 04 P0 acceptance criterion, verified at Phase 04 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Implementation-vs-ancillary scope, ceiling rule, out-of-scope BLOCKED response, recovery paths, and three enforcement layers recorded and internally consistent.

### Wire Proof (Phase 04 P0)

1. `project.yaml` schema includes `permitted_languages` as optional field, validated in CI.
2. Input AI adapter enforces ceiling check in at least one successful test run.

## Risks

| Risk | Mitigation |
|------|------------|
| Input AI over-declares languages beyond what use case needs | Recovery path 2 -- orchestrator returns to Input AI to re-scope |
| `permitted_languages` drifts out of sync with project needs | git history tracks all `project.yaml` changes; Owner controls file |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[ADR-004 Phase Registry Governance]]
- [[ADR-005 Caveman Compression Policy per Agent]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
