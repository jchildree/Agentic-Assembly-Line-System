# ADR-015 Build Completion Report Schema

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-015
**Status:** ACCEPTED
**Ratified:** 2026-06-01 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Authors:** Joseph Childree
**Affected Layers:** Build AI - QA AI - Handover Protocol

---

## Context

The Build Completion Report is produced by Build AI's Handover Subagent and consumed by QA AI. REQ-002 describes its purpose and triggers its Report Event (ADR-011), but no ADR pins its schema. QA AI (Phase 05) must parse this report reliably across sessions. `orchestrator/build-report.js` implements a specific field structure in Phase 04 -- that structure becomes the schema contract once QA AI depends on it.

**Phase 04 code gap:** `build-ai-loop.js` currently calls `buildCompletionReport()` directly in the main loop rather than delegating to a Handover Subagent. This is a known implementation shortcut; the Handover Subagent refactor is a Phase 04 P1 item before Phase 05 starts.

---

## Decision

The Build Completion Report schema is a pinned cross-agent contract. Build AI must produce a report that conforms to this schema. QA AI may rely on this schema without negotiation.

### Required Fields

| Field | Type | Description |
|-------|------|-------------|
| run_id | string | Matches the handover envelope `run_id` |
| project_slug | string | Vault project slug |
| summary | string | Plain-text build summary (no HTML) |
| artifacts | array of ArtifactEntry | Files produced during the build |
| open_issues | array of string | Non-blocking issues found; empty array if none |

**ArtifactEntry shape:**

| Field | Type | Description |
|-------|------|-------------|
| path | string | Vault-relative path from `source_files` in the handover envelope |
| sha256 | string | SHA-256 hex digest of the artifact at handover time |

### File Location and Naming

```
/vault/{project-slug}/docs/build-completion-{run_id}.html
```

The report is written as HTML for human readability. The file is SHA-pinned in the handover envelope `source_files` array before delivery to QA AI (ADR-003).

### Schema Evolution

Any change to the required fields is a breaking change for QA AI. Breaking changes require an ADR amendment and a Phase 05 adapter update before the new schema ships.

---

## Consequences

| Positive | Negative |
|----------|----------|
| QA AI parse logic is stable across Build AI sessions | Schema changes require an ADR amendment |
| SHA-pin in handover guarantees report integrity | HTML limits machine parse speed; a future ADR may add a JSON twin |
| `open_issues` gives QA AI explicit non-blocking findings to evaluate | |

---

## Acceptance Criteria (Phase 04 P0)

1. `orchestrator/build-report.js` generates a report containing all required fields.
2. QA AI adapter (Phase 05) parses the report using this schema without custom negotiation.
3. The report SHA-256 appears in the handover envelope `source_files` before delivery.

---

## Related Notes

- [[REQ-002 Build AI]] -- section 5 describes Build Completion Report purpose
- [[ADR-003 Handover Protocol]] -- defines source_files SHA-pin contract
- [[ADR-011 QA Event-Driven Monitoring]] -- Report Event triggers QA AI on this file
- [[ADR Registry]]
