---
confidence: HIGH
source: .claude/hooks/wiki-memory-inject.js (full file)
suggested: 2026-05-25
topic: hooks/wiki-memory-inject
---

# Suggestion: Wiki Memory Inject Hook Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Wiki Memory Inject Hook.md`:

```markdown
# Wiki Memory Inject Hook

**File:** `.claude/hooks/wiki-memory-inject.js`
**Type:** SessionStart (fires once at the start of each Claude Code session)

## What It Does

Scans `docs/Obsidian Vault/` for the first subdirectory, then looks inside for a file ending in `Index.md` (case-insensitive). If found, injects its content as session context under the heading `## Project Wiki Index`.

Content is capped at 8KB. If the index exceeds 8KB, it is truncated with the note `[wiki index truncated at 8KB]`.

## Why This Matters

Every Claude Code session for this project starts with the vault index already in context. Claude does not need to be told to read the wiki -- it is already loaded. This makes the master index the most important file in the vault.

## Implication for the Vault

The file that gets injected is the first `*Index.md` found in the vault directory (alphabetical order). Currently `ADR Index.md` would be picked up. A dedicated `Agentic Assembly Line Index.md` starting with "Agentic" would NOT sort before "ADR" alphabetically.

To guarantee the master index is injected, name it so it sorts first, or rename `ADR Index.md` to something that does not end in `Index.md` (e.g., `ADR Registry.md`).

## Graceful Fail

Any error in the hook produces empty output. The session continues normally. No error is surfaced to the user.
```

## Why

The wiki-memory-inject hook is a non-obvious architectural pattern: the vault's index doubles as session context. Understanding this changes how the vault master index should be named and structured. MEDIUM confidence on the alphabetical sort implication (inferred from code behavior) but HIGH on the hook mechanism itself.
