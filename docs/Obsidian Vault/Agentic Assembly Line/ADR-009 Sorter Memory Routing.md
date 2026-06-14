# ADR-009 Sorter Memory Routing

**Status:** SUPERSEDED
**Superseded by:** ADR-020 (2026-06-14)
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Affected Layers:** Memory - Orchestration

## Decision

All memory writes in AAL pass through a deterministic routing script -- the Sorter -- before landing in the vault. The Sorter and the ADR-002 ACL hook are chained, non-bypassable pre-write hooks: the agent originates the write, the Sorter routes and reclassifies, the ACL hook enforces, then it lands. Handovers are exempt -- they are routing signals, not memory (ADR-002, ADR-003). The Sorter classifies each write by source agent, project scope, and content type, then routes it to the correct vault zone. When classification is ambiguous or input is untagged, the Sorter invokes an LLM call to resolve.

As a side effect of every relevant write, the Sorter appends to `/vault/{project-slug}/memory/qa/pending-review.md` (the QA Staging List) so QA AI reads only a curated delta on each invocation rather than re-reading all memory.

## Why a Routing Layer Instead of Direct Agent Writes

Direct writes require each agent to know the full vault layout and zone rules. A routing layer centralizes that knowledge. It also lets the ACL hook verify destinations rather than trusting agent judgment, and enables the Staging List pattern without changing agent behavior or prompts.

## Why Deterministic-First with LLM Fallback

Classification inputs -- source agent, project-specific flag, content type, declared memory location -- are enumerable and rule-matchable in constant time. LLM calls are invoked only when rules fail: ambiguous content type, missing tags, or conflicting signals. This keeps per-write cost and latency near zero for the common case.

## Classification Inputs

| Input | Source |
|-------|--------|
| Source agent | `AAL_AGENT_ID` env var |
| Project scope | Handover envelope `phase_id` or explicit tag |
| Content type | File extension + frontmatter tags |
| Declared location | Optional `memory_zone` frontmatter field |
| Requires output | Optional `output_required` frontmatter field |

## Global vs Project Memory Enforcement

Global memory zones (`/vault/memory/`) store only non-project state or reusable cross-project memories. Sorter enforces this: if an agent writes project-specific content to a global zone, Sorter reclassifies it to the correct project zone and logs the reclassification. Agents are not expected to know the distinction; Sorter is the authority.

## Considered Alternatives

| Alternative | Rejection |
|-------------|-----------|
| Agents write directly to vault zones | Requires every agent to know full ACL rules; brittle when layout changes |
| Full LLM classification on every write | Adds latency and cost to all memory operations; most writes are unambiguous |
| Rule-only, no LLM fallback | Fails silently on untagged or ambiguous inputs; corrupts memory layout |

---

## Related Notes

- [[ADR-002 Vault ACL Architecture]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[REQ-005 Memory System]]
