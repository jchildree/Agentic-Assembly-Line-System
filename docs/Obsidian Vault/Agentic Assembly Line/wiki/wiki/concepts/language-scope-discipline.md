# Language Scope Discipline

**Governed by:** [[sources/adr-008|ADR-008]]

## Core Rule

`languages_declared` in the handover envelope is a hard boundary. Build AI must not produce code in any language absent from this list. Framework selection is advisory only -- written in the handover body, not enforced.

## Who Sets What

| Actor | Sets |
|-------|------|
| Owner | `permitted_languages` ceiling in `/vault/{project-slug}/project.yaml` |
| Input AI | `languages_declared` -- a bounded subset of `permitted_languages` per run |
| Build AI | Enforces -- returns BLOCKED if task requires an unlisted language |

If `permitted_languages` is absent or empty: no ceiling applies. If `languages_declared` is absent or empty: run is unconstrained within the ceiling.

## Out-of-Scope Response

When Build AI encounters a task requiring an unlisted language:

1. Write new handover with `status: BLOCKED`
2. Add entry to `blockers` naming the out-of-scope language
3. Return to orchestrator

Attempting the task or warning via `open_questions` is not permitted.

## Recovery Paths

1. **Owner expands ceiling** -- adds language to `permitted_languages` in `project.yaml`, re-runs from Input AI
2. **Input AI re-scope** -- orchestrator returns handover to Input AI to re-declare within current ceiling

## Enforcement Layers

| Layer | Check |
|-------|-------|
| Input AI adapter (write) | `languages_declared` subset of `permitted_languages` |
| Orchestrator (read) | Same check before Build AI invocation |
| CI `validate-handover.yml` | Same check against project config |

## Related

- [[entities/input-ai|Input AI]], [[entities/build-ai|Build AI]]
- [[concepts/handover-protocol|Handover Protocol]]
- [[sources/adr-008|ADR-008]]
