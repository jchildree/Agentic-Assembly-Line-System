# Wiki Memory Inject Hook

**File:** `.claude/hooks/wiki-memory-inject.js`
**Type:** SessionStart (fires once at session start)

## What It Does

Scans `docs/Obsidian Vault/` for the first subdirectory, then looks inside for a file ending in `Index.md` (case-insensitive). If found, injects its content as session context under `## Project Wiki Index`. Content capped at 8KB. Truncated with `[wiki index truncated at 8KB]` if exceeded.

## Why This Matters

Every Claude Code session starts with the vault index already in context. Claude does not need to be told to read the wiki -- it is already loaded. This makes the master index the most important file in the vault.

## Naming Requirement

The injected file is the first `*Index.md` (case-insensitive) found directly inside the vault subdirectory. Nested files (e.g., `wiki/wiki/index.md`) are not found. The master index must live at the top level of the vault folder and end with `Index.md`.

Currently: `Agentic Assembly Line Index.md` is the target file.

## Graceful Fail

Any error in the hook produces empty output. Session continues normally. No error surfaced to user.

---

## Related Notes

- [[Agentic Assembly Line Index]]
- [[Check-Encoding Hook]]
- [[AAL Project Overview]]
