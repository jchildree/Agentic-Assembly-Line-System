# Sorter

**Type:** Deterministic routing script (LLM fallback for ambiguous cases)

## Role

Routes all memory writes from agents to the correct vault zone before the ACL hook sees them. No agent writes to the vault directly. The Sorter is the single authority on vault zone classification.

As a side effect of every relevant write, appends to the QA Staging List (`/vault/{project-slug}/memory/qa/pending-review.md`) so QA AI reads only a curated delta per invocation.

## Classification Inputs

| Input | Source |
|-------|--------|
| Source agent | `AAL_AGENT_ID` env var |
| Project scope | Handover envelope `phase_id` or explicit tag |
| Content type | File extension + frontmatter tags |
| Declared location | Optional `memory_zone` frontmatter field |
| Requires output | Optional `output_required` frontmatter field |

## Three Paths

- **Add path:** new memory write -- classify, route, trigger Auditing SubAgent
- **Update path:** existing memory update -- identify target, confirm location, write
- **Output path:** memory query -- search all relevant blocks, return result, trigger Auditing SubAgent

## Output Path Resolution

The Output path branches on who is asking:

| Query Type | Block Search Order | Stop Rule |
|-----------|-------------------|-----------|
| User Query | Project Docs, Queries, Input, Build, QA, Tools | Does NOT stop at first hit -- checks all blocks for accuracy |
| AI Query | Asking agent's own memory first, then Input, Project Docs, Build, Queries, QA, Tools | No repeated checks |

Large result sets use cursor-based pagination to avoid context overflow. Every Output triggers the Auditing SubAgent, which packages the result for the correct landing (User vs AI destination).

## Global vs Project Enforcement

If an agent writes project-specific content to a global zone, Sorter reclassifies it to the correct project zone and logs the reclassification. Agents are not expected to know the distinction.

## Why Deterministic-First

Classification inputs are enumerable and rule-matchable in constant time. LLM fallback fires only for ambiguous content type, missing tags, or conflicting signals -- keeping per-write latency near zero for the common case.

## Related

- [[entities/auditing-subagent|Auditing SubAgent]] -- triggered after every Add and Output
- [[concepts/memory-architecture|Memory Architecture]]
- [[sources/adr-009|ADR-009]]
- [[sources/req-005|REQ-005]]
