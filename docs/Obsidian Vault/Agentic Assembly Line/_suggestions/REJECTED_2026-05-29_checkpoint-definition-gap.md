---
confidence: MEDIUM
source: CONTEXT.md (Checkpoint definition) vs concepts/memory-architecture.md; broken alias in entities/qa-ai.md line 26
suggested: 2026-05-29
topic: concepts/memory-architecture
---

# Suggestion: Define Checkpoint in memory-architecture (Alias Target Has No Definition)

`entities/qa-ai.md` line 26 links `[[concepts/memory-architecture|Checkpoint]]`, aliasing "Checkpoint" to the memory-architecture page. But `concepts/memory-architecture.md` never defines Checkpoint -- it only covers the Staging List. A reader following that link finds no Checkpoint definition. CONTEXT.md and `concepts/qa-event-driven-monitoring` reference Checkpoint, but the aliased target page is silent.

## Content to Add (new subsection in memory-architecture.md, after "QA Staging List")

### Checkpoint

A marker QA AI writes to `/vault/{project-slug}/memory/qa/` after each invocation, recording the last Staging List item processed. The next QA invocation resumes from this marker and reads only the delta since -- never re-reading all memory. See [[concepts/qa-event-driven-monitoring|QA Event-Driven Monitoring]].

## Why

The Checkpoint is a first-class domain term (defined in CONTEXT.md, avoid-list: cursor/offset/last-read marker) and the mechanism that makes QA's O(delta) reads possible. An alias pointing at a page that does not define the term is a dangling reference. Either define it where qa-ai.md points (recommended) or repoint the alias to qa-event-driven-monitoring. MEDIUM because the fix direction (which page owns the definition) is a small editorial choice.
