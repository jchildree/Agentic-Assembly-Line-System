# AAL Vault Folder Layout

Single Obsidian vault at `/vault/`. Two-level structure: global (cross-project) and per-project. Folder-based ACL enforced by `vault-acl.js` hook reading `.vault-acl.json`. All writes routed through Sorter before ACL hook. See [[ADR-002 Vault ACL Architecture]].

## Zone Map

```text
/vault/
  .vault-acl.json              <- ACL map, PR-reviewed
  |
  +-- memory/                  <- global: non-project memories + reusable cross-project
  |     input/                 <- Input AI global memories
  |     build/                 <- Build AI global memories
  |     qa/                    <- QA AI global memories (private to QA)
  |
  +-- docs/                    <- global: cross-project ADRs, skills, reference docs
  |
  +-- queries/                 <- global: cross-project query history, usage stats
  |
  +-- tools/                   <- global: tools, snippets, repos, language configs
  |
  +-- {project-slug}/          <- per-project (re-instanced per project)
        memory/
          input/               <- project Input AI RAM
          build/               <- project Build AI RAM
          qa/                  <- project QA private memory (invisible to Input + Build)
            pending-review.md  <- Sorter-maintained QA Staging List
        docs/                  <- project ADRs, requirements, drawings, reports, artifacts
        queries/               <- project query history, repeated code, statistics
        handover/              <- ADR-003 envelope files only
```

## ACL Summary

### Global Zones

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `memory/input/` | WRITE | READ | READ | WRITE | READ |
| `memory/build/` | READ | WRITE | READ | WRITE | READ |
| `memory/qa/` | NONE | NONE | WRITE | READ (audit) | READ |
| `docs/` | READ | READ | READ | READ | READ |
| `queries/` | WRITE | WRITE | READ | WRITE | READ |
| `tools/` | READ | WRITE | READ | WRITE | READ |

### Per-Project Zones

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `memory/input/` | WRITE | READ | READ | WRITE | READ |
| `memory/build/` | READ | WRITE | READ | WRITE | READ |
| `memory/qa/` | NONE | NONE | WRITE | WRITE (staging) | READ |
| `docs/` | WRITE | WRITE (scoped) | READ | WRITE (routing) | READ |
| `queries/` | WRITE | WRITE | READ | WRITE | READ |
| `handover/` | WRITE own phase | WRITE own phase | WRITE own phase | READ | READ |

## Why This Layout

- `memory/qa/` invisibility to Input and Build preserves QA review independence
- Folder-based ACL survives file additions without config updates
- Global zones store only non-project state -- Sorter enforces this and reclassifies misrouted writes
- Per-project zones re-instance per project slug; no cross-project bleed

## Enforcement

`vault-acl.js` hook runs on every agent write and on `pre-commit`. Three violations in one run halts that agent. All writes logged to `/logs/vault-writes.jsonl`. CI runs `validate-vault-acl.yml` on PRs touching `/vault/`.

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-009 Sorter Memory Routing]]
