# Wiki Index

**Read this file first on every query.** Find relevant pages here, then read them.

Last updated: 2026-05-28

## Entities

| Page | Summary |
|------|---------|
| [[entities/input-ai\|Input AI]] | First agent; requirements gathering; Gemini provider; `lite` compression |
| [[entities/build-ai\|Build AI]] | Second agent; implementation; Claude Code; `ultra` compression; Lazy Scaffolding |
| [[entities/qa-ai\|QA AI]] | Third agent; independent reviewer; OpenAI; `full` compression; event-driven |
| [[entities/uat-create\|UAT Create]] | Deterministic packager (not LLM); adapts scripts; delivers UAT Package |
| [[entities/sorter\|Sorter]] | Deterministic memory router; LLM fallback; maintains QA Staging List |
| [[entities/orchestrator\|Orchestrator]] | Thin Node.js state machine; no inference; coordinates all adapters |
| [[entities/handover-subagent\|Handover Subagent]] | Forked subagent; generates handovers; runs Makeover validation loop |
| [[entities/auditing-subagent\|Auditing SubAgent]] | Triggered by Sorter; maintains memory quality and cross-vault consistency |

## Concepts

| Page | Summary |
|------|---------|
| [[concepts/handover-protocol\|Handover Protocol]] | ADR-003 envelope schema, validation pipeline, artifact vs handover distinction |
| [[concepts/memory-architecture\|Memory Architecture]] | Two-level vault, ACL enforcement, permission matrix, QA Staging List |
| [[concepts/phase-governance\|Phase Governance]] | One-FOCUS invariant, phase table, ADR lifecycle, Owner ratification |
| [[concepts/lazy-scaffolding\|Lazy Scaffolding]] | Demand-driven file/folder/schema creation; no upfront stubs |
| [[concepts/caveman-compression\|Caveman Compression]] | Tier assignments per agent, override conditions, mandatory token logging |
| [[concepts/language-scope-discipline\|Language Scope Discipline]] | permitted_languages ceiling, BLOCKED response, recovery paths, 3-layer enforcement |
| [[concepts/web-search-policy\|Web Search Policy]] | Permitted agents and scopes, 4-tier source system, handover flagging |
| [[concepts/uat-mode-policy\|UAT Mode Policy]] | Manual default, PASS/FAIL signals, FAIL correction loop, retry cap |
| [[concepts/qa-event-driven-monitoring\|QA Event-Driven Monitoring]] | Report Events, Staging List delta, Checkpoint pattern |

## Sources -- ADRs

| Page | Summary |
|------|---------|
| [[sources/adr-001\|ADR-001]] | Multi-provider federation; adapter interface; provider assignment |
| [[sources/adr-001a\|ADR-001A]] | Input AI = Gemini; terminal loop; native search; session compression |
| [[sources/adr-002\|ADR-002]] | Single vault; folder ACL; QA privacy; write logging |
| [[sources/adr-003\|ADR-003]] | Handover envelope schema; 4-layer validation; immutability rule |
| [[sources/adr-004\|ADR-004]] | Phase Registry governance; one-FOCUS invariant; ADR lifecycle |
| [[sources/adr-005\|ADR-005]] | Compression tiers per agent; override conditions; token logging |
| [[sources/adr-006\|ADR-006]] | UAT mode policy; PASS/FAIL signals; FAIL correction loop; retry cap |
| [[sources/adr-007\|ADR-007]] | Web search policy; 4-tier sources; web_sources envelope field |
| [[sources/adr-008\|ADR-008]] | Language scope discipline; BLOCKED on out-of-scope; 3-layer enforcement |
| [[sources/adr-009\|ADR-009]] | Sorter routing; deterministic-first; global vs project enforcement |
| [[sources/adr-010\|ADR-010]] | Lazy Scaffolding; demand-driven creation; no upfront stubs |
| [[sources/adr-011\|ADR-011]] | QA event-driven; Report Events; Staging List delta; Checkpoint |

## Sources -- REQs

| Page | Summary |
|------|---------|
| [[sources/req-001\|REQ-001]] | Input AI requirements; 6 responsibilities; constraints; Handover Subagent usage |
| [[sources/req-002\|REQ-002]] | Build AI requirements; 5 responsibilities; Build Completion Report |
| [[sources/req-003\|REQ-003]] | QA AI requirements; 7 responsibilities including UAT Script Review and Method Determination |
| [[sources/req-004\|REQ-004]] | UAT Create requirements; deterministic; 4 responsibilities only |
| [[sources/req-005\|REQ-005]] | Memory System; Sorter paths; Auditing SubAgent; Queries and Tools zones |

## Sources -- Domain

| Page | Summary |
|------|---------|
| [[sources/context-md\|CONTEXT.md]] | Canonical domain glossary; all terms, avoid-lists, key distinctions |
| [[sources/aal-orchestrator-state-machine\|AAL Orchestrator State Machine]] | Six-transition run state machine; adapter interface; cost reporting |
