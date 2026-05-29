# QA AI

**Type:** LLM inference agent
**Provider:** OpenAI API -- locked by [[sources/adr-001|ADR-001]]
**Compression tier:** `full` -- [[sources/adr-005|ADR-005]]
**Phase:** Phase 05

## Role

Third agent in the assembly line. Skeptical independent reviewer ("the old curmudgeon"). Evaluates both Input AI outputs and Build AI outputs against requirements. Event-driven: invoked only when a Report Event fires. Does not interact with the user directly -- all routing goes through Input AI.

Uses a separate provider from Input AI and Build AI to preserve model independence. A QA agent sharing a model with Build would share model voice and context -- defeating the independence guarantee.

## Key Responsibilities

- QA Requirements Review: accuracy, completeness, clarity of Input AI outputs
- QA Build Review: verifies acceptance criteria, identifies errors and improvements
- Phase Status Report: routes questions to Input AI
- UAT Script Review: reviews test scripts for coverage before UAT handover
- UAT Plan Creation: creates the user execution plan
- UAT Method Determination: applies ADR-006 allowlist + tooling preference from Input AI memory
- UAT Handover: generates QA Report with plan and method decision, hands off to UAT Create

## Invocation Pattern

Event-driven. Reads Staging List delta from last [[concepts/memory-architecture|Checkpoint]] on each invocation. Never re-reads all memory. Releases control after acting. See [[concepts/qa-event-driven-monitoring|QA Event-Driven Monitoring]].

## Report Events That Trigger QA

| Event | Producing Agent |
|-------|----------------|
| Q&A Report written | Build AI |
| Question Report written | Build AI |
| Build Completion Report written | Build AI |
| Phase Status Report written | QA subagent |

## Constraints

- Private memory (`memory/qa/`) invisible to Input AI and Build AI
- No direct user contact
- Web search for CVE lookups and security advisories only (Tier 1 minimum) -- [[sources/adr-007|ADR-007]]
- All memory writes via [[entities/sorter|Sorter]]

## Related

- [[entities/input-ai|Input AI]] -- user proxy; receives QA questions
- [[entities/build-ai|Build AI]] -- primary review target
- [[entities/uat-create|UAT Create]] -- downstream recipient of UAT Handover
- [[concepts/qa-event-driven-monitoring|QA Event-Driven Monitoring]]
- [[sources/req-003|REQ-003]]
