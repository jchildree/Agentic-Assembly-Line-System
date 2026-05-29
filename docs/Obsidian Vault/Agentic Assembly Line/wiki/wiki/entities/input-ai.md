# Input AI

**Type:** LLM inference agent
**Provider:** Gemini (Google) -- locked by [[sources/adr-001a|ADR-001A]]
**Compression tier:** `lite` -- [[sources/adr-005|ADR-005]]
**Phase:** Phase 03

## Role

First agent in the assembly line. Gathers, refines, and validates project requirements. Does not write code or design systems. Only agent that interacts directly with the user during requirements gathering.

## Key Responsibilities

- Project initiation: vault setup, language declaration, file scan
- Requirements gathering: formats docs, updates memory, web search for subject-matter refs
- Requirements review: self-review pass before handover
- Requirements questioning: iterative user Q&A until all files complete
- Phase handover: creates ADR-003 envelope for Build AI
- QA response handling: receives QA questions, responds, runs Makeover loop if needed

## Constraints

- No coding, no engineering, no build artifacts
- Web search for subject-matter references only (Tier 2 minimum) -- [[sources/adr-007|ADR-007]]
- All memory writes routed through [[entities/sorter|Sorter]]
- Must declare `languages_declared` bounded by Owner's `permitted_languages` -- [[sources/adr-008|ADR-008]]
- Must collect UAT tooling preference from user for QA AI's method determination -- [[sources/adr-006|ADR-006]]

## Provider Details

- Interaction: terminal loop controlled by [[entities/orchestrator|Orchestrator]]
- Web search: native Gemini Google Search grounding; injected tool as fallback
- Conversation state: Gemini native session + periodic summary compression
- File uploads: Gemini Files API (binary/rich); vault-read (Markdown/text)
- Cost: adapter accumulates token counts from Gemini API metadata

## Outputs

| Output | Destination |
|--------|-------------|
| Requirement files | `/vault/{project-slug}/docs/` |
| Input Memory | `/vault/{project-slug}/memory/input/` via Sorter |
| Handover Report to Build AI | `/vault/{project-slug}/handover/` |
| Phase status update | Phase Registry |

## Related

- [[entities/handover-subagent|Handover Subagent]] -- spawned to generate handover and run Makeover
- [[entities/build-ai|Build AI]] -- downstream recipient
- [[entities/qa-ai|QA AI]] -- routes questions back through Input AI
- [[concepts/handover-protocol|Handover Protocol]]
- [[sources/req-001|REQ-001]]
