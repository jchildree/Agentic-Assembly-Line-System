# ADR-007: Web Search Policy

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-007
**Status:** PROPOSED
**Date:** 2026-05-27
**Authors:** Joseph Childree
**Affected Layers:** Agents, Adapters, Memory, Handover Protocol

---

## Context

Three AAL agents have access to web search capabilities via their respective providers. Without a policy, agents may retrieve content from unreliable sources, fail to flag web-sourced content in handovers, and make implementation or security decisions based on unvetted material. This ADR defines which agents may search, what they may search for, what source quality is required, and how web-sourced content is declared in handover envelopes.

---

## Decision

### Permitted Agents

| Agent | Permitted | Scope |
|-------|-----------|-------|
| Input AI | Yes | Subject-matter references for requirements gathering |
| Build AI | Yes | Library/API documentation, version compatibility, language spec references |
| QA AI | Yes | CVE lookups, known bug databases, security advisories |
| UAT Create | No | No permitted use case |

### Source Tier System

Web sources are classified into four tiers. The tier list lives at `/vault/memory/web-source-tiers.md` and is maintained by Memory subagents via Sorter. All updates require Owner approval before committing.

| Tier | Source Types | Examples |
|------|-------------|---------|
| 1 | Official project docs, government and standards bodies, CVE/NVD databases | docs.python.org, NIST, nvd.nist.gov, RFC documents |
| 2 | Established technical publications, major vendor blogs with citations | MDN, AWS/Google/Azure official blogs, OWASP |
| 3 | Community sources with editorial review | Stack Overflow accepted answers, GitHub issues on official repos |
| 4 | Unreviewed community content | Reddit, personal blogs, forums without editorial review |

**Per-agent minimum tier:**

| Agent | Minimum Tier |
|-------|-------------|
| Input AI | Tier 2 |
| Build AI | Tier 1 |
| QA AI | Tier 1 |

### Handover Flagging

Any agent that uses web search must include a `web_sources` array in the handover envelope. Each entry contains:

```yaml
web_sources:
  - url: "https://nvd.nist.gov/vuln/detail/CVE-2024-12345"
    tier: 1
    confidence: high
```

The `confidence` field uses the same vocabulary as the existing ADR-003 envelope `confidence` field: `high`, `medium`, or `low`.

### No Qualifying Result

When web search returns no results meeting the agent's minimum tier:

- **Input AI:** May fall back to a below-minimum source. Must set `confidence: low` on that entry in `web_sources` and add an entry to `open_questions` in the envelope.
- **Build AI:** Must return a BLOCKED handover with an entry in `blockers` naming the missing authoritative source.
- **QA AI:** Must return a BLOCKED handover with an entry in `blockers` naming the missing authoritative source.

Implementation and security decisions require authoritative sources. Requirements gathering may proceed with a low-confidence caveat.

### Tier List Maintenance

The tier list at `/vault/memory/web-source-tiers.md` is the canonical source of truth. Memory subagents may propose additions or reclassifications via Sorter (ADR-009). Sorter queues pending updates for Owner review. No tier list change takes effect until Owner approves.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Agents cannot silently use forum posts or unvetted sources for implementation decisions | Tier 1 requirement may block Build AI and QA AI when authoritative docs are unavailable |
| `web_sources` array gives QA AI full audit trail of upstream search activity | Input AI low-confidence fallback introduces uncertainty that must be resolved downstream |
| Tier list is living and maintained -- does not require ADR amendment per update | Owner approval on tier list updates adds latency for urgent additions (e.g., new CVE database) |

---

## Exit Criteria for ACCEPTED

1. Owner sign-off via CODEOWNERS
2. `web_sources` added to ADR-003 envelope schema as an optional field (patch version bump, no migration required)
3. `/vault/memory/web-source-tiers.md` seeded with initial tier list entries
4. Input AI adapter enforces Tier 2 minimum and populates `web_sources` in at least one successful test run (proof-of-wire)

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| Agent cites a Tier 1 source that has since been deprecated or superseded | Memory subagents flag stale sources during tier list maintenance; `confidence` field allows downstream agents to re-evaluate |
| Build AI retrieves library docs for the wrong version | Agent must include library version in search query; version mismatch flagged as `confidence: low` in `web_sources` |
| Tier list grows stale if Owner approval for updates is slow | Sorter queues pending updates visibly; Owner sees backlog in vault; urgent entries can be expedited by Owner |

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation -- defines which providers each agent uses (and therefore which search mechanisms are available)
- **ADR-001A:** Input AI Provider Selection -- Gemini native Google Search grounding is the primary search mechanism for Input AI
- **ADR-003:** Handover Protocol -- `web_sources` is a new optional field added to the envelope schema
- **ADR-009:** Sorter Memory Routing -- routes tier list updates from Memory subagents to Owner approval queue

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
