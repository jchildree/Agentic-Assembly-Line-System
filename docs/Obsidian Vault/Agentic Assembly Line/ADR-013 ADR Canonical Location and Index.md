# ADR-013 ADR Canonical Location and Index

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-29
**Affected Layers:** Governance - Documentation

## Decision

ADRs are vault-canonical. The single source of truth for every ADR is `docs/Obsidian Vault/Agentic Assembly Line/`, filename `ADR-### Title.md`. `ADR Registry.md` is the canonical index. The flat `docs/ADR-*.md` copies and `docs/INDEX.md` are retired.

## Context

Every ADR existed twice: a flat kebab copy in `docs/` and a titled copy in the Obsidian vault. The two drifted -- ADR-001A diverged in both wording and completeness between the copies. Two sources of truth that disagree make Owner ratification ambiguous: it is unclear which file is being signed.

## Why Vault-Canonical

The project's tooling already assumes the vault: the wiki-memory-inject hook, the `[[wikilink]]` backlink graph, the CONTEXT.md glossary, and the wiki index all live there. The flat `docs/` copies were an export that nothing re-synced.

## Why Not Git-Canonical (`/docs/adr/`)

Considered: keep ADRs as flat, git-friendly Markdown in `/docs/adr/` and treat the vault as a generated view. Rejected -- no generator exists, so the vault view would rot the same way the `docs/` copies did, and it abandons the backlink graph the rest of the docs depend on.

## Consequences

| Positive | Negative |
|----------|----------|
| One source of truth; ratification is unambiguous | ADRs are reviewed in-vault, not as plain GitHub files |
| Backlink graph and wiki index stay coherent | The vault path contains spaces -- tooling must quote paths |
| No drift between duplicate copies | One-time deletion of the richer `docs/` copies (content ported first) |

## Migration

1. Port any content unique to a `docs/` copy into its vault twin (ADR-001A first -- its `docs/` copy was the fuller one).
2. Delete `docs/ADR-*.md` and `docs/INDEX.md`.
3. Update `ADR Registry.md` rules to point at the vault path.

## Related Notes

- [[ADR Registry]]
- [[ADR-001A Input AI Provider Selection]]
