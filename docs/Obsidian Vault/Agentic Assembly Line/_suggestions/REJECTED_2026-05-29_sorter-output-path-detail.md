---
confidence: HIGH
source: REQ-005 Memory System (Output Path section, lines 82-92)
suggested: 2026-05-29
topic: entities/sorter
---

# Suggestion: Sorter Entity Missing Output-Path Query Resolution Detail

`entities/sorter.md` lists three paths (Add / Update / Output) but compresses the Output path to one line: "memory query -- search all relevant blocks, return result, trigger Auditing SubAgent." REQ-005 specifies non-obvious resolution behavior that is currently undocumented in the wiki.

## Content to Add (new subsection under "Three Paths")

### Output Path Resolution

The Output path branches on who is asking:

| Query Type | Block Search Order | Stop Rule |
|-----------|-------------------|-----------|
| User Query | Project Docs, Queries, Input, Build, QA, Tools | Does NOT stop at first hit -- checks all blocks for accuracy |
| AI Query | Asking agent's own memory first, then Input, Project Docs, Build, Queries, QA, Tools | No repeated checks |

Large result sets use cursor-based pagination to avoid context overflow. Every Output triggers the Auditing SubAgent, which packages the result for the correct landing (User vs AI destination).

## Why

The "check all blocks, never stop at first answer" rule for User queries and the distinct search ordering for AI queries are deliberate accuracy-vs-latency design choices in REQ-005 (lines 82-92), not derivable from the current one-line summary. Cursor pagination is an explicit constraint (REQ-005 line 140). Source is the approved REQ doc, so evidence is HIGH.
