---
confidence: HIGH
source: docs/Obsidian Vault/Agentic Assembly Line/AAL Vault Folder Layout.md vs docs/ADR-002-memory-vault-acl-hook.md
suggested: 2026-05-28
topic: conflicts/vault-folder-layout-vs-adr-002
---

# Conflict: AAL Vault Folder Layout Contradicts ADR-002

## Not a suggestion -- requires human decision

`AAL Vault Folder Layout.md` defines a zone structure that is completely different from ADR-002.

## Vault Folder Layout file zones

- `shared/` (requirements/, patterns/, feedback/, edge-cases/, budget/, decisions/)
- `qa-only/` (private-notes/, review-drafts/, curmudgeon-log.md)
- `qa-reports/` (input-reports/, build-reports/)
- `handover/`

## ADR-002 zones

- `/vault/memory/input/`, `/vault/memory/build/`, `/vault/memory/qa/`
- `/vault/docs/`, `/vault/queries/`, `/vault/tools/`
- `/vault/{project-slug}/memory/...`, `/vault/{project-slug}/docs/`, `/vault/{project-slug}/handover/`

## Assessment

`AAL Vault Folder Layout.md` appears to be a pre-ADR-002 draft. ADR-002 (PROPOSED 2026-05-25/26) is the current authoritative source for vault structure. The Layout file has not been updated to reflect ADR-002 decisions.

## Action required

Owner must decide: update `AAL Vault Folder Layout.md` to match ADR-002, or ratify the Layout file as the intended structure and amend ADR-002. Do not merge this file into the wiki until resolved.

## Why

Both files are referenced as authoritative. The conflict will cause agents reading either source to operate with different vault assumptions. No suggestion generated -- this is a human-decision conflict.
