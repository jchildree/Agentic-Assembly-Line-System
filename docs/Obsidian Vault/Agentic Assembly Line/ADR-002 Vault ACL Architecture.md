# ADR-002 Vault ACL Architecture

**Status:** PROPOSED
**Date:** 2026-05-25 (updated 2026-05-26)
**Affected Layers:** Memory - Orchestration - CI

## Decision

Single Obsidian vault at `/vault/` with a two-level zone structure -- global (cross-project) and per-project -- enforced by a pre-write ACL hook (`vault-acl.js`). All writes are routed through the Sorter before the ACL hook sees them (ADR-009).

## Why Single Vault (Not Separate Vaults)

One search index, one backlink graph, one git history. Isolation handled programmatically, not by vault topology.

## Vault Layout

```text
/vault/
  memory/                   <- global: non-project memories + reusable cross-project memories
    input/
    build/
    qa/
  docs/                     <- global docs (cross-project ADRs, skills)
  queries/                  <- global query history
  tools/                    <- global tools, snippets, repos (all projects)
  {project-slug}/           <- per-project (re-instances per project)
    memory/
      input/                <- project-specific Input AI memories
      build/                <- project-specific Build AI memories
      qa/                   <- project-specific QA memories (private, QA-write only)
        pending-review.md   <- Sorter-maintained QA Staging List
    docs/                   <- project docs (ADRs, requirements, drawings, reports, artifacts)
    queries/                <- project-specific queries
    handover/               <- ADR-003 envelope files only
```

**Global memory rule:** `/vault/memory/` stores only non-project state or memories reusable across projects. Project-specific content must land in `/vault/{project-slug}/memory/`. The Sorter (ADR-009) enforces this and reclassifies misrouted writes.

## ACL Enforcement Mechanism

- Each agent identified by `AAL_AGENT_ID` env var (set by orchestrator, adapters cannot override).
- `vault-acl.js` hook runs on every agent write and on `pre-commit`.
- Hook reads `.vault-acl.json` (checked-in, PR-reviewed).
- Violations logged to `/logs/acl-violations.log`.
- Three violations in one run -- orchestrator halts that agent.
- Every write logged to `/logs/vault-writes.jsonl` (agent, path, timestamp, SHA-256).

## Permission Matrix

### Global Zones

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `/vault/memory/input/` | WRITE | READ | READ | WRITE (routing) | READ |
| `/vault/memory/build/` | READ | WRITE | READ | WRITE (routing) | READ |
| `/vault/memory/qa/` | NONE | NONE | WRITE | READ (audit) | READ |
| `/vault/docs/` | READ | READ | READ | READ | READ |
| `/vault/queries/` | WRITE | WRITE | READ | WRITE | READ |
| `/vault/tools/` | READ | WRITE | READ | WRITE | READ |

### Per-Project Zones (`/vault/{project-slug}/`)

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `memory/input/` | WRITE | READ | READ | WRITE | READ |
| `memory/build/` | READ | WRITE | READ | WRITE | READ |
| `memory/qa/` | NONE | NONE | WRITE | WRITE (staging) | READ |
| `docs/` | WRITE | WRITE (scoped) | READ | WRITE (routing) | READ |
| `queries/` | WRITE | WRITE | READ | WRITE | READ |
| `handover/` | WRITE own phase | WRITE own phase | WRITE own phase | READ | READ |

QA private memory (`memory/qa/`) is invisible to Input AI and Build AI -- preserves review independence. The Sorter has READ access to the global QA zone for audit purposes only.

## Why Folder-Based ACL (Not File-Based)

File-based ACL requires updating the config on every new file. Folder-based ACL survives additions/reorganizations automatically.

## CI Enforcement

`validate-vault-acl.yml` dry-runs hook against any PR touching `/vault/`. Fails PR on violation.

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-009 Sorter Memory Routing]]
- [[AAL Vault Folder Layout]]
