# LLM Wiki Pattern

Pattern for building personal knowledge bases where an LLM incrementally writes and maintains a persistent wiki. Source: `docs/llm-wiki.md`.

## Core Idea

Instead of RAG (re-deriving from raw docs each query), the LLM builds a persistent, interlinked markdown wiki. Knowledge compounds -- cross-references, contradictions, and synthesis are built up incrementally rather than re-derived per query.

## Three Layers

| Layer | Owner | Description |
|-------|-------|-------------|
| Raw sources | Human | Immutable source docs (articles, papers, etc.) |
| The wiki | LLM | LLM-generated markdown -- summaries, entities, concepts |
| The schema | Human + LLM | Config doc (CLAUDE.md/AGENTS.md) defining wiki conventions |

## Key Operations

- **Ingest** -- drop new source, LLM reads + integrates into wiki (may touch 10-15 pages)
- **Query** -- ask against wiki; good answers can be filed back as new pages
- **Lint** -- periodic health check for contradictions, orphan pages, stale claims

## Special Files

- **index.md** -- content-oriented catalog; LLM reads first when answering queries
- **log.md** -- append-only chronological record of ingests, queries, lint passes

## Related

- [[Claude-ITect-Skill Update Index]]
- [[obsidian-vault]]
