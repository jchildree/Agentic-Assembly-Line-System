# Web Source Tiers

Owner-controlled. Agents read this file to classify web sources used in handovers.
Changes require Owner sign-off (CODEOWNERS).

## Tier Definitions

| Tier | Types | Examples |
|------|-------|---------|
| 1 | Official docs, government/standards bodies, CVE/NVD databases | docs.python.org, NIST, nvd.nist.gov, RFCs, MDN |
| 2 | Established technical publications, major vendor blogs with citations | AWS/Google/Azure official blogs, OWASP, InfoQ |
| 3 | Community sources with editorial review | Stack Overflow accepted answers, official repo GitHub issues |
| 4 | Unreviewed community content | Reddit, personal blogs, unmoderated forums |

## Per-Agent Minimums

| Agent | Minimum Tier | Fallback Rule |
|-------|-------------|--------------|
| Input AI | 2 | May use below-minimum; must set `confidence: low` + add `open_questions` entry |
| Build AI | 2 | May fall back to Tier 3 (`confidence: low` + `open_questions`); below Tier 3 = BLOCKED |
| QA AI | 1 | No qualifying result = BLOCKED with `blockers` entry naming missing source |

## Approved Sources

This list is non-exhaustive. Agents may cite unlisted sources at the appropriate tier.
Owner expands this list as new authoritative sources are identified.

### Tier 1

- https://docs.python.org -- Python language documentation
- https://nodejs.org/en/docs -- Node.js documentation
- https://developer.mozilla.org -- MDN Web Docs (web standards)
- https://nvd.nist.gov -- National Vulnerability Database
- https://www.rfc-editor.org -- IETF RFC archive
- https://www.w3.org -- W3C standards

### Tier 2

- https://aws.amazon.com/blogs -- AWS official blog
- https://cloud.google.com/blog -- Google Cloud official blog
- https://azure.microsoft.com/en-us/blog -- Microsoft Azure official blog
- https://owasp.org -- OWASP security guidance
- https://www.infoq.com -- InfoQ technical articles
- https://github.com -- Official repository READMEs and issues (not discussions)

### Tier 3

- https://stackoverflow.com -- Stack Overflow accepted answers only
- https://news.ycombinator.com -- Hacker News (cited expert commentary only)
