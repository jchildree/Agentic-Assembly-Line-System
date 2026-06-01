# ADR-003 Handover Protocol

**Status:** ACCEPTED
**Date:** 2026-05-25 (updated 2026-05-26)
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Orchestration - Agents - CI

## Context

Agents run on different providers and cannot share in-process state. They need a provider-neutral, file-based contract to hand work across boundaries. Without a strict schema, handovers drift into ambiguous prose and the orchestrator cannot reliably route.

## Decision

Every handover is a single Markdown file with strict YAML frontmatter (envelope) and a free-form Markdown body. Schema-validated in CI. Provider-neutral by design.

The handover envelope is the routing signal only. Content is carried by Artifacts -- separate files SHA-pinned in the envelope `source_files` list.

## Filename Convention

```text
PHASE-{NN}-{FROM_AGENT}-TO-{TO_AGENT}-{ISO_TIMESTAMP}.md
```

Example: `PHASE-03-INPUT-TO-BUILD-2026-05-25T14-30-00Z.md`

Colons replaced with hyphens for cross-OS safety.

## Envelope Fields

| Section | Key Fields |
|---------|-----------|
| Identity | `schema_version`, `run_id`, `handover_id`, `phase_id` |
| Routing | `from_agent`, `from_provider`, `to_agent`, `to_provider` |
| Lifecycle | `issued_at`, `status` (READY/BLOCKED/RETURNED/SUPERSEDED), `replaces` |
| Payload | `languages_declared`, `source_files` (SHA-pinned), `acceptance_criteria` |
| Notes | `open_questions`, `blockers`, `confidence` (high/medium/low) |
| Audit | `producer_run_log`, `producer_cost_estimate_usd` |

## Envelope Schema (v1.0)

```yaml
---
# Identity
schema_version: "1.0"                # Must match handover.schema.json version
run_id: "AAL-RUN-20260525-0001"      # Unique per orchestrator run
handover_id: "PHASE-03-INPUT-TO-BUILD-2026-05-25T14-30-00Z"
phase_id: "03"

# Routing
from_agent: "input-ai"               # Producer
from_provider: "gemini"              # Opaque to schema; meaningful to adapter
to_agent: "build-ai"                 # Consumer
to_provider: "claude-code"

# Lifecycle
issued_at: "2026-05-25T14:30:00Z"
status: "READY"                      # READY | BLOCKED | RETURNED | SUPERSEDED
replaces: null                       # Or "<previous handover_id>" if this is a revision

# Payload Manifest
languages_declared: ["javascript", "powershell"]   # Hard scope for Build AI per ADR-008
source_files:                        # Files the consumer must read; SHA pinned
  - path: "shared/requirements/core-features.md"
    sha256: "abc123def456..."
acceptance_criteria:                 # What "complete" means for this handover
  - id: "AC-03-01"
    description: "All P0 user stories scaffolded in code."

# Producer Notes
open_questions: []                   # If non-empty, status must be BLOCKED
blockers: []                         # If non-empty, status must be BLOCKED
confidence: "high"                   # high | medium | low

# Audit
producer_run_log: "/runs/AAL-RUN-20260525-0001/input-ai.log"
producer_cost_estimate_usd: 0.42
---

# Handover Body

[Free-form Markdown. The producing agent writes additional context, summaries,
specific call-outs for the consumer, and anything that would be lost in the
structured envelope.]
```

## JSON Schema (Excerpt)

The authoritative validator, stored at `/schemas/handover.schema.json`:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "AAL Handover Envelope v1.0",
  "type": "object",
  "required": [
    "schema_version", "run_id", "handover_id", "phase_id",
    "from_agent", "from_provider", "to_agent", "to_provider",
    "issued_at", "status", "languages_declared",
    "source_files", "acceptance_criteria",
    "open_questions", "blockers", "confidence"
  ],
  "properties": {
    "schema_version":      { "const": "1.0" },
    "phase_id":            { "type": "string", "pattern": "^[0-9]{2}$" },
    "from_agent":          { "enum": ["input-ai", "build-ai", "qa-ai", "orchestrator"] },
    "to_agent":            { "enum": ["input-ai", "build-ai", "qa-ai", "uat-create"] },
    "status":              { "enum": ["READY", "BLOCKED", "RETURNED", "SUPERSEDED"] },
    "confidence":          { "enum": ["high", "medium", "low"] },
    "languages_declared":  { "type": "array", "items": { "type": "string", "minLength": 1 } },
    "source_files": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["path", "sha256"],
        "properties": {
          "path":   { "type": "string", "pattern": "^[a-zA-Z0-9_\\-./]+$" },
          "sha256": { "type": "string", "pattern": "^[a-f0-9]{64}$" }
        }
      }
    },
    "acceptance_criteria": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "required": ["id", "description"],
        "properties": {
          "id":          { "type": "string", "pattern": "^AC-[0-9]{2}-[0-9]{2}$" },
          "description": { "type": "string", "minLength": 10 }
        }
      }
    }
  },
  "allOf": [
    {
      "if": { "properties": { "status": { "const": "BLOCKED" } } },
      "then": {
        "anyOf": [
          { "properties": { "blockers":        { "minItems": 1 } } },
          { "properties": { "open_questions":  { "minItems": 1 } } }
        ]
      }
    }
  ]
}
```

## Key Invariant

`BLOCKED` status requires at least one entry in `blockers` or `open_questions`. Status fields cannot lie -- enforced by JSON Schema `allOf` clause.

## Recognized Artifact Types

Artifacts are the content payload -- separate files in `/vault/{project-slug}/docs/` that get SHA-pinned in `source_files`. The envelope format does not govern artifact content.

| Artifact Type | Format | Author Agent | Home Path |
|--------------|--------|-------------|-----------|
| Q&A Report | Markdown | Build AI (Inquiry Subagent) | `{project-slug}/docs/` |
| Question Report | Markdown | Build AI (Inquiry Subagent) | `{project-slug}/docs/` |
| Build Completion Report | HTML | Build AI | `{project-slug}/docs/` |
| Phase Status Report | Markdown | QA subagent | `{project-slug}/docs/` |
| UAT Report | Markdown | QA AI / UAT Create | `{project-slug}/docs/` |
| Handover Report | Markdown | Input AI or QA (handover subagent) | `{project-slug}/handover/` |

Report Events fired by Q&A Report, Question Report, and Build Completion Report writes trigger QA AI invocation (ADR-011). QA-authored artifacts (Phase Status Report, UAT Report) do not trigger QA.

## Validation Pipeline (4 layers)

1. Producer adapter validates before writing -- bad envelope never reaches vault
2. Pre-commit hook validates every staged handover file
3. CI workflow `validate-handover.yml` -- fails PR on schema violation or broken SHA pins
4. Orchestrator validates on read before invoking next adapter

## Why This Format

| Alternative | Rejection Reason |
|-------------|-----------------|
| JSON-only | Loses Markdown body where producers communicate nuance |
| Provider-specific tool-call format | Locks to one provider -- defeats ADR-001 |
| Database row | Adds service dependency; files are debuggable and replayable |
| Unstructured Markdown | Allows ambiguity; ambiguity is what this design prevents |

## Immutability Rule

Once written, a handover is append-only. Updates require a new file with `replaces: <prior_handover_id>`.

## Schema Evolution

- Patch (new optional fields): bump patch digit, no migration
- Minor (new required field): bump minor, write migration script
- Major: new schema file, transition window with both versions accepted

---

## Consequences

| Positive | Negative |
|----------|----------|
| Provider-neutral; survives an agent swapping providers | Producers must learn the envelope schema |
| Schema-validated -- ambiguity caught in CI | Schema evolution needs a migration discipline |
| Artifacts SHA-pinned -- tamper-evident | SHA pins must be recomputed on artifact change |

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 03 P0 acceptance criterion, verified at Phase 03 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Envelope schema, field definitions, JSON Schema excerpt, validation-pipeline design, and filename convention recorded and internally consistent.

### Wire Proof (Phase 03 P0)

1. `handover.schema.json` published and CI-enforced (`validate-handover.yml`).
2. Producer adapter + orchestrator both validate against the schema in at least one test run.

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[AAL Vault Folder Layout]]
