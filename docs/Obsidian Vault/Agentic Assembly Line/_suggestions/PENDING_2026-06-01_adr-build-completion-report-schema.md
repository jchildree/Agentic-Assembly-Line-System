---
name: adr-build-completion-report-schema
description: ADR pinning the Build Completion Report HTML schema as a cross-agent contract between Build AI and QA AI
metadata:
  type: project
  confidence: MEDIUM
  source: orchestrator/build-report.js (untracked Phase 04 file) + REQ-002 section 5
  suggested: 2026-06-01
  topic: adr/contracts
---

# Suggestion: ADR-014 Build Completion Report Schema

## Proposed ADR Content

**ADR-014 Build Completion Report Schema Contract**

**Status:** PROPOSED
**Affected Layers:** Build AI - QA AI - Handover Protocol

### Decision

The Build Completion Report is a cross-agent contract. Build AI produces it; QA AI consumes it. Its schema must be pinned so QA AI can parse it reliably regardless of which Claude Code session generated the build.

Required fields in every Build Completion Report:

| Field | Type | Description |
|-------|------|-------------|
| run_id | string | Matches the handover envelope run_id |
| project_slug | string | Vault project slug |
| summary | string | Plain-text build summary |
| artifacts | array | Each entry: { path, sha256 } |
| open_issues | array | Non-blocking issues found during build |

The report is written as HTML to `/vault/{project-slug}/docs/build-completion-{run_id}.html` and SHA-pinned in the handover envelope `source_files` array before delivery to QA AI (ADR-003).

### Why

QA AI triggers on a Report Event from the Build Completion Report (ADR-011). If the report format is unspecified, QA AI cannot reliably extract summary, artifacts, or open issues for its review. `build-report.js` implements this schema now (Phase 04) but no ADR binds it as a contract.

### Consequences

| Positive | Negative |
|----------|----------|
| QA AI parse logic is stable across Build AI sessions | Schema changes require an ADR amendment |
| SHA-pin in handover guarantees report integrity | HTML format limits machine-readability; future ADR may add JSON twin |

## Why

`orchestrator/build-report.js` is an untracked Phase 04 file generating HTML with a specific field structure. REQ-002 section 5 describes the report but does not pin its schema. QA AI (Phase 05) will need a stable contract to parse it -- better to formalize before Phase 05 starts.
