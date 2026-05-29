# Build AI

**Type:** LLM inference agent
**Provider:** Claude Code (Anthropic SDK/CLI) -- locked by [[sources/adr-001|ADR-001]]
**Compression tier:** `ultra` -- [[sources/adr-005|ADR-005]]
**Phase:** Phase 04

## Role

Second agent in the assembly line. Implements against the validated handover spec from Input AI. Uses only declared languages. Applies [[concepts/lazy-scaffolding|Lazy Scaffolding]] throughout -- creates no structure until the build step that needs it executes.

## Key Responsibilities

- Build ingest: validates ADR-003 envelope, checks for blockers and open questions
- Build plans: reviews phase requirements, plans execution order
- Build builds: executes plan via subagents, demand-driven structure creation
- Input report: routes questions to Input AI via Q&A Report or Question Report artifacts
- Build Completion Report: HTML artifact that triggers QA AI invocation

## Constraints

- Only uses languages in handover `languages_declared` -- [[sources/adr-008|ADR-008]]
- No upfront skeleton, stubs, or placeholder files -- [[sources/adr-010|ADR-010]]
- Does not ask user directly -- all questions route through Input AI
- Web search for library/API docs and version compatibility only (Tier 1 minimum) -- [[sources/adr-007|ADR-007]]
- All memory writes via [[entities/sorter|Sorter]]

## Outputs

| Output | Destination |
|--------|-------------|
| Q&A Report or Question Report | `/vault/{project-slug}/docs/` |
| Build Completion Report (HTML) | `/vault/{project-slug}/docs/` |
| Handover to QA AI | `/vault/{project-slug}/handover/` |
| RETURNED handover to Input AI | `/vault/{project-slug}/handover/` |
| Build Memory | `/vault/{project-slug}/memory/build/` via Sorter |

## Related

- [[entities/input-ai|Input AI]] -- upstream; questions route back here
- [[entities/qa-ai|QA AI]] -- downstream reviewer
- [[concepts/lazy-scaffolding|Lazy Scaffolding]]
- [[concepts/language-scope-discipline|Language Scope Discipline]]
- [[sources/req-002|REQ-002]]
