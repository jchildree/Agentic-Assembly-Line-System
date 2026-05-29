---
confidence: HIGH
source: ADR-007 (lines 20, 60) vs ADR-002 / AAL Vault Folder Layout / CONTEXT.md / concepts/memory-architecture
suggested: 2026-05-29
topic: concepts/web-search-policy
---

# Suggestion: web-source-tiers.md Path Conflicts With Canonical Vault Layout

The web source tier list path is inconsistent across the project. It must be reconciled before any agent or hook tries to read or seed it.

## The Conflict

ADR-007 and the two wiki pages derived from it place the tier list at:

```
/vault/_global/memory/web-source-tiers.md
```

But `/vault/_global/` does not exist in the canonical zone map. ADR-002, `AAL Vault Folder Layout`, `CONTEXT.md`, and `concepts/memory-architecture` all define global memory as:

```
/vault/memory/        (global)
/vault/{project-slug}/memory/   (per-project)
```

There is no `_global` folder anywhere else in the project. The tier list is global cross-project state, so the canonical path should be:

```
/vault/memory/web-source-tiers.md
```

## Where It Appears (all need the same fix once Owner decides)

- `ADR-007 Web Search Policy.md` lines 20, 60 (and root `docs/ADR-007-web-search-policy.md` lines 31, 73, 91)
- `concepts/web-search-policy.md` line 16
- `sources/adr-007.md` line 7

## Why

Five canonical sources (ADR-002, folder layout, CONTEXT, memory-architecture, REQ-005) use `/vault/memory/` for global state; only ADR-007 introduces `/vault/_global/memory/`. This is an upstream error in ADR-007 propagated faithfully into the wiki. Both ADRs are PROPOSED (not ACCEPTED), so this is a correctable drift rather than a ratified-conflict. Resolution is the Owner's call, but the layout strongly implies `/vault/memory/web-source-tiers.md`. Fix ADR-007 first, then the two wiki pages follow.
