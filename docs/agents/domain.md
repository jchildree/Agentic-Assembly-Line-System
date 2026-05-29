# Domain Docs

## Context and Vocabulary

Project domain glossary lives in `CONTEXT.md` at the repo root.
If `CONTEXT-MAP.md` exists, the repo is multi-context -- each context has its own `CONTEXT.md`.

When exploring the codebase or writing code, tests, or documentation:
- Use vocabulary from `CONTEXT.md` exactly as defined. Add missing terms there.
- Respect ADRs in `docs/Obsidian Vault/[Project Name]/ADR-*.md` (or `docs/adr/`).
- Do not re-propose changes an accepted ADR already settled.

## Layout

- Single-context repo: one `CONTEXT.md` plus ADRs at repo root or `docs/adr/`
- Multi-context repo: `CONTEXT-MAP.md` at root pointing to per-context `CONTEXT.md` files

## Consumer Rules

1. Read `CONTEXT.md` before naming anything new.
2. Name a module after a concept not in `CONTEXT.md`? Add the term there first.
3. Check ADRs before proposing architectural changes. An ADR may already settle the question.
