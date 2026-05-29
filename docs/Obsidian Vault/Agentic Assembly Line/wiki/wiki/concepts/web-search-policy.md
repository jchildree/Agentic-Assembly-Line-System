# Web Search Policy

**Governed by:** [[sources/adr-007|ADR-007]]

## Permitted Agents and Scopes

| Agent | Permitted | Scope |
|-------|-----------|-------|
| Input AI | Yes | Subject-matter references for requirements gathering |
| Build AI | Yes | Library/API docs, version compatibility, language spec references |
| QA AI | Yes | CVE lookups, known bug databases, security advisories |
| UAT Create | No | No permitted use case |

## Source Tier System

Tier list lives at `/vault/memory/web-source-tiers.md`. Memory subagents maintain it via Sorter. All updates require Owner approval.

| Tier | Source Types |
|------|-------------|
| 1 | Official project docs, government/standards bodies, CVE/NVD databases |
| 2 | Established technical publications, major vendor blogs with citations |
| 3 | Community sources with editorial review |
| 4 | Unreviewed community content |

**Per-agent minimums:** Input AI = Tier 2 -- Build AI = Tier 1 -- QA AI = Tier 1

## Handover Flagging

Agents using web search must include `web_sources` in the handover envelope:

```yaml
web_sources:
  - url: "https://nvd.nist.gov/vuln/detail/CVE-2024-12345"
    tier: 1
    confidence: high
```

## No Qualifying Result

- **Input AI:** May fall back below minimum tier. Must set `confidence: low` and add `open_questions` entry.
- **Build AI / QA AI:** Must return BLOCKED handover with `blockers` entry.

## Related

- [[entities/input-ai|Input AI]], [[entities/build-ai|Build AI]], [[entities/qa-ai|QA AI]]
- [[concepts/handover-protocol|Handover Protocol]]
- [[sources/adr-007|ADR-007]]
