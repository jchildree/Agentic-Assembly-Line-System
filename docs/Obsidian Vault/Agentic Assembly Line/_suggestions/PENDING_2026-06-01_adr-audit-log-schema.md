---
name: adr-audit-log-schema
description: ADR for the audit log schema and retention policy -- logs/credential-use.jsonl is live but no ADR governs it
metadata:
  type: project
  confidence: MEDIUM
  source: logs/credential-use.jsonl (untracked file in git status) + ADR-009 emitAgentInvocation commit
  suggested: 2026-06-01
  topic: adr/observability
---

# Suggestion: ADR-014 Audit Log Schema and Retention

## Proposed ADR Content

**ADR-014 Audit Log Schema and Retention**

**Status:** PROPOSED
**Affected Layers:** Observability - Security
**Parent ADR:** ADR-012 (Unified Cross-Provider Cost Report)

### Decision

Every agent invocation emits one JSON line to `logs/credential-use.jsonl`. This file is the canonical audit trail for credential use, agent invocations, and token consumption.

**Log entry schema:**

```json
{
  "ts": "ISO-8601",
  "run_id": "string",
  "agent": "input-ai | build-ai | qa-ai",
  "provider": "gemini | claude | openai",
  "tier": "lite | standard | ultra",
  "tokens_in": 0,
  "tokens_out": 0,
  "cost_usd": 0.0,
  "status": "ok | error | blocked"
}
```

**Retention:**

- `logs/` is gitignored; never committed.
- Logs older than 90 days may be deleted by the Owner.
- No PII or prompt content is written to the log.

**Access:**

- Read by the cost tracker for daily rollup (ADR-012).
- Read by the observability module for operator reports (REQ-010).
- Not accessible to any AI agent.

### Why

`logs/credential-use.jsonl` exists as an untracked file (visible in git status). The commit `feat: emitAgentInvocation -- ADR-005 tier + token log per invocation` (2599f67) added the logging behavior. ADR-010 (Observability) and ADR-012 (Cost Report) depend on this log but neither defines its schema. Without a schema ADR, the log format can drift between adapters.

## Why

Untracked `logs/credential-use.jsonl` is clearly in use. ADR-012 aggregates cost data that originates here. No ADR defines what each line contains or what access controls apply. Agents must not read their own audit trail.
