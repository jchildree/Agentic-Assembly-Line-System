# ADR-009: Sorter Memory Routing

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-009
**Status:** PROPOSED
**Date:** 2026-05-26
**Authors:** Joseph Childree
**Affected Layers:** Memory · Orchestration · Agents

---

## Context

Three agents write to a shared vault (ADR-002). Without routing discipline, writes can land in the wrong zone, global memory can accumulate project-specific content, and output queries can return stale or misrouted results. Agents cannot be trusted to self-classify -- they run on different providers with no shared state, and classification errors compound silently over time.

A single routing script that sits between agent writes and the vault enforces consistent classification, prevents misrouting, and provides a stable audit surface. The Sorter is that script.

---

## Decision

**Primary Decision:** All agent memory writes and output queries are routed through the Sorter before reaching the vault. The Sorter is a deterministic routing script with an LLM fallback for ambiguous cases.

| Aspect | Details |
|--------|---------|
| **Role** | Single point of routing for all vault writes and output queries |
| **Classification** | Deterministic rules first; LLM fallback for unresolvable ambiguity |
| **Global vs project** | `/vault/memory/` stores only non-project state or reusable cross-project memories. Project-specific content must land in `/vault/{project-slug}/memory/`. Sorter enforces and reclassifies misrouted writes. |
| **QA Staging List** | Sorter maintains `pending-review.md` in each project QA memory zone; appended on every relevant Input/Build write |
| **Trigger** | Sorter Add and Update operations trigger the Auditing SubAgent (Excalidraw 05.2) |
| **Audit** | All Sorter decisions logged to `/logs/sorter-decisions.jsonl` |

---

## Add Path (no output required)

Triggered when an agent writes new memory with no output needed.

| Step | Decision |
|------|----------|
| Source identification | Where did the input come from? (User, Input, Build, QA, Other) -- identified via `AAL_AGENT_ID` |
| Scope check | Is this content project-specific? |
| Location check | Is a memory location explicitly declared in the write request? |
| Content classification | What is the subject or description of the content? |
| Tag addition | Add routing tags if missing |
| Output | Write to classified zone; trigger Auditing SubAgent |

---

## Update Path (no output required)

Triggered when an agent updates an existing memory entry.

| Step | Decision |
|------|----------|
| Source identification | Where did the input come from? |
| Target identification | Which file does this update? |
| Location confirmation | Confirm the file's current zone |
| Tag update | Update routing tags if needed |
| Output | Write update; trigger Auditing SubAgent |

---

## Output Path (output required)

Triggered when an agent or user queries memory.

### User Query

Check memory blocks in order: Project Docs, Queries, Input, Build, QA, Tools. Does not stop at the first answer -- checks all blocks to ensure accuracy. Uses indexing and cursor-based pagination to speed up the process. Triggers Auditing SubAgent on result.

### AI Query

Identifies the requesting agent. Checks that agent's own memory first, then searches: Input, Project Docs, Build, Queries, QA, Tools (no repeated checks). Triggers Auditing SubAgent on result.

---

## Classification Inputs

When deterministic routing is ambiguous, the LLM fallback receives the following inputs:

| Input | Description |
|-------|-------------|
| `source_agent` | Agent ID via `AAL_AGENT_ID` |
| `project_scope` | Is this project-specific? |
| `content_type` | What type of content is this? |
| `declared_location` | Did the agent specify a target path? |
| `requires_output` | Does this write require a query response? |

---

## Global vs Project Enforcement

The Sorter applies this rule on every write:

- Content that is not project-specific, or is reusable across projects, routes to the global `/vault/memory/` zone.
- Content that is project-specific routes to `/vault/{project-slug}/memory/`.
- If a write is misrouted (project content in global zone or vice versa), the Sorter reclassifies before writing.

---

## QA Staging List

For every relevant write from Input AI or Build AI, the Sorter appends a summary entry to:

```
/vault/{project-slug}/memory/qa/pending-review.md
```

This is the delta feed for QA AI (ADR-011). QA reads only the entries since its last Checkpoint, not all accumulated memory.

---

## Why This Pattern Over Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Agents self-classify | Different providers, no shared state -- classification drift inevitable |
| File-based ACL only | ACL prevents unauthorized writes but does not route authorized ones to the correct zone |
| Separate vaults per project | Loses the cross-project backlink graph and unified query surface |
| No central routing | Misrouted writes accumulate silently; no audit trail |

---

## Consequences

| Positive | Negative |
|----------|----------|
| Single routing surface -- all misrouting is detectable | Sorter is in the critical path of every vault write |
| Global vs project boundary enforced programmatically | LLM fallback adds latency for ambiguous writes |
| QA Staging List maintained automatically -- no per-event wiring needed | Sorter decisions log grows unbounded (rotation needed) |
| Auditing SubAgent has a reliable trigger point | One more component to keep synchronized with vault schema changes |

---

## Related ADRs

- **ADR-002:** Memory Architecture -- Single Vault with ACL Hook (the vault the Sorter writes to)
- **ADR-011:** QA Event-Driven Monitoring (the QA Staging List the Sorter maintains)
- **ADR-001:** Multi-Provider Agent Federation (the source of `AAL_AGENT_ID`)

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
