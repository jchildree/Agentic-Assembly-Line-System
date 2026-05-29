# Memory Architecture

**Governed by:** [[sources/adr-002|ADR-002]], [[sources/adr-009|ADR-009]], [[sources/req-005|REQ-005]]

## Two-Level Structure

Single Obsidian vault at `/vault/`. Two levels: global (cross-project) and per-project (re-instanced per project slug).

### Global Zones

| Zone | Purpose |
|------|---------|
| `/vault/memory/input/` | Non-project Input AI memories; reusable cross-project memories |
| `/vault/memory/build/` | Non-project Build AI memories; reusable cross-project memories |
| `/vault/memory/qa/` | Non-project QA memories -- private to QA AI |
| `/vault/docs/` | Global ADRs, skills, cross-project reference docs |
| `/vault/queries/` | Cross-project query history |
| `/vault/tools/` | Global tools, snippets, repos, language configurations |

### Per-Project Zones

| Zone | Description |
|------|-------------|
| `memory/input/` | Input AI RAM -- recent chats, decisions, docs, ADRs, reports |
| `memory/build/` | Build AI RAM -- build chats, issues, decisions, repeated code |
| `memory/qa/` | QA private memory -- Staging List, Checkpoints. Not visible to Input or Build |
| `docs/` | Project ADRs, requirements, drawings, reports, artifacts |
| `queries/` | Project query history, repeated code, statistics |
| `handover/` | ADR-003 envelope files only |

## ACL Enforcement

Each agent identified by `AAL_AGENT_ID` env var. `vault-acl.js` hook runs on every write and on `pre-commit`. Violations logged to `/logs/acl-violations.log`. Three violations in one run halts that agent.

## Permission Matrix (per-project zones)

| Zone | Input AI | Build AI | QA AI | Sorter |
|------|----------|----------|-------|--------|
| `memory/input/` | WRITE | READ | READ | WRITE |
| `memory/build/` | READ | WRITE | READ | WRITE |
| `memory/qa/` | NONE | NONE | WRITE | WRITE (staging) |
| `docs/` | WRITE | WRITE (scoped) | READ | WRITE (routing) |
| `handover/` | WRITE own phase | WRITE own phase | WRITE own phase | READ |

## QA Staging List

[[entities/sorter|Sorter]] appends to `/vault/{project-slug}/memory/qa/pending-review.md` on every relevant write. QA AI reads only the delta since its last Checkpoint -- never re-reads all memory. See [[concepts/qa-event-driven-monitoring|QA Event-Driven Monitoring]].

## Checkpoint

A marker QA AI writes to `/vault/{project-slug}/memory/qa/` after each invocation, recording the last Staging List item processed. The next QA invocation resumes from this marker and reads only the delta since -- never re-reading all memory. See [[concepts/qa-event-driven-monitoring|QA Event-Driven Monitoring]].

## Related

- [[entities/sorter|Sorter]]
- [[entities/auditing-subagent|Auditing SubAgent]]
- [[sources/adr-002|ADR-002]]
- [[sources/adr-009|ADR-009]]
