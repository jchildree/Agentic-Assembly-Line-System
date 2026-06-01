# ADR-007 Web Search Policy

**Status:** ACCEPTED
**Date:** 2026-05-27
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Agents, Adapters, Memory, Handover Protocol

## Decision

### Permitted Agents

| Agent | Permitted | Scope |
|-------|-----------|-------|
| Input AI | Yes | Subject-matter references for requirements gathering |
| Build AI | Yes | Library/API docs, version compatibility, language spec references |
| QA AI | Yes | CVE lookups, known bug databases, security advisories |
| UAT Create | No | No permitted use case |

### Source Tier System

Tier list lives at `/vault/docs/web-source-tiers.md` (global reference-docs zone, all-READ per ADR-002). Owner-owned: changes land via git, gated by CODEOWNERS on that path. No agent writes it -- web-permitted agents READ it and raise gaps via `open_questions` (Input AI) or a BLOCKED `blockers` entry (Build/QA); the Owner folds approved sources in. A source-trust list is a privilege boundary, kept out of autonomous agent reach by design.

| Tier | Source Types | Examples |
|------|-------------|---------|
| 1 | Official docs, government/standards bodies, CVE/NVD databases | docs.python.org, NIST, nvd.nist.gov, RFCs |
| 2 | Established technical publications, major vendor blogs with citations | MDN, AWS/Google/Azure official blogs, OWASP |
| 3 | Community sources with editorial review | Stack Overflow accepted answers, official repo GitHub issues |
| 4 | Unreviewed community content | Reddit, personal blogs, unmoderated forums |

**Per-agent minimum tier:**

| Agent | Minimum Tier |
|-------|-------------|
| Input AI | Tier 2 |
| Build AI | Tier 2 |
| QA AI | Tier 1 |

### Handover Flagging

Agents that use web search must include a `web_sources` array in the handover envelope:

```yaml
web_sources:
  - url: "https://nvd.nist.gov/vuln/detail/CVE-2024-12345"
    tier: 1
    confidence: high
```

`confidence` values: `high`, `medium`, `low` (matches ADR-003 envelope vocabulary).

### No Qualifying Result

- **Input AI:** May fall back to below-minimum source. Must set `confidence: low` on that entry and add an `open_questions` entry.
- **Build AI:** May fall back to a Tier 3 source. Must set `confidence: low` on that entry and add an `open_questions` entry; QA and UAT are the backstop. Below Tier 3, return BLOCKED with a `blockers` entry naming the missing authoritative source.
- **QA AI:** Must return BLOCKED handover with `blockers` entry naming the missing authoritative source.

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 03 P0 acceptance criterion, verified at Phase 03 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Permitted agents, tier system, per-agent minimums, `web_sources` envelope shape, and no-qualifying-result fallbacks recorded and internally consistent.

### Wire Proof (Phase 03 P0)

1. `web_sources` added to ADR-003 envelope schema as optional field (patch bump, no migration).
2. `/vault/docs/web-source-tiers.md` seeded with initial tier list; CODEOWNERS entry added for that path.
3. Input AI adapter enforces Tier 2 minimum and populates `web_sources` in at least one test run.

## Risks

| Risk | Mitigation |
|------|------------|
| Agent cites a Tier 1 source that has since been deprecated | Memory subagents flag stale sources during maintenance; `confidence` field allows downstream re-evaluation |
| Build AI retrieves library docs for wrong version | Agent must include version in search query; mismatch flagged `confidence: low` |
| Tier list grows stale if Owner approval is slow | Sorter queues updates visibly; urgent entries expedited by Owner |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-001A Input AI Provider Selection]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
