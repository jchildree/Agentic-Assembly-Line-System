# ADR-003: Handover Protocol -- Provider-Neutral Markdown Envelope

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-003
**Status:** PROPOSED
**Date:** 2026-05-25
**Authors:** Joseph Childree
**Affected Layers:** Orchestration, Agents, CI

---

## Context

From ADR-001, agents run on different providers. From ADR-002, they share the vault but write into different folders. They communicate only through files. That file format is the contract.

A bad handover format kills the project quietly: ambiguous fields make Build hallucinate scope; missing acceptance criteria let QA grade against the wrong bar; provider-specific fields lock us into one model. The envelope has to be **strict, neutral, and self-describing**.

---

## Decision

**Primary Decision:** Every handover is a single Markdown file with a strict YAML frontmatter envelope and a Markdown body, validated by JSON Schema in CI.

| Aspect | Details |
|--------|---------|
| **Format** | Markdown file. YAML frontmatter (envelope). Markdown body (free-form context from producing agent). |
| **Location** | `/vault/{project-slug}/handover/`. Filename encodes phase + direction + ISO timestamp. |
| **Schema** | JSON Schema at `/schemas/handover.schema.json`. Versioned via `schema_version` field. |
| **Validation** | `validate-handover.yml` GitHub Action on every PR touching `/vault/{project-slug}/handover/`. Local validator runs in adapter before write. |
| **Provider neutrality** | No field references any specific model, API, or vendor. Provider identifiers are opaque strings consumed only by adapters. |
| **Immutability** | Once written, a handover is append-only. Updates require a new handover file referencing the previous via `replaces`. |

---

## Filename Convention

```
PHASE-{NN}-{FROM_AGENT}-TO-{TO_AGENT}-{ISO_TIMESTAMP}.md
```

Examples:
```
PHASE-03-INPUT-TO-BUILD-2026-05-25T14-30-00Z.md
PHASE-04-BUILD-TO-QA-2026-05-26T09-15-22Z.md
PHASE-04-QA-TO-INPUT-2026-05-26T11-02-44Z.md
PHASE-04-QA-TO-BUILD-2026-05-26T11-04-10Z.md
```

Colons in timestamps replaced with hyphens for cross-OS filesystem safety.

---

## Recognized Artifact Types

Artifacts are the content payload -- separate files in `/vault/{project-slug}/docs/` that get SHA-pinned in `source_files`. The envelope format does not govern artifact content.

| Artifact Type | Format | Author Agent | Home Path |
|--------------|--------|-------------|-----------|
| Q&A Report | Markdown | Build AI subagent | `{project-slug}/docs/` |
| Question Report | Markdown | Build AI subagent | `{project-slug}/docs/` |
| Build Completion Report | HTML | Build AI | `{project-slug}/docs/` |
| Phase Status Report | Markdown | QA subagent | `{project-slug}/docs/` |
| UAT Report | Markdown | QA AI / UAT Create | `{project-slug}/docs/` |
| Handover Report | Markdown | Input AI or QA (handover subagent) | `{project-slug}/handover/` |

Report Events fired by Q&A Report, Question Report, Build Completion Report, and Phase Status Report writes trigger QA AI invocation (ADR-011).

---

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
from_provider: "tbd"                 # Opaque to schema; meaningful to adapter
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
  - path: "shared/decisions/ADR-010-foo.md"
    sha256: "789xyz..."
acceptance_criteria:                 # What "complete" means for this handover
  - id: "AC-03-01"
    description: "All P0 user stories scaffolded in code."
  - id: "AC-03-02"
    description: "No language used outside `languages_declared`."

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
structured envelope. Body is for humans and consuming agents to read; the
envelope is what tools and CI validate.]

## Summary
...

## Critical Notes for Consumer
...

## Out-of-Scope (Explicit)
...
```

---

## JSON Schema (Excerpt)

The authoritative validator. Stored at `/schemas/handover.schema.json`:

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

The `allOf` clause enforces the rule that **`BLOCKED` is not allowed unless something is actually blocking**. Status fields cannot lie.

---

## Validation Pipeline

1. **Producer adapter** validates before writing. If invalid, the adapter refuses the write and records an error in its run log. No bad envelope ever reaches the vault.
2. **Pre-commit hook** validates every staged handover file.
3. **CI workflow** (`validate-handover.yml`) re-validates on every PR. Fails the PR on schema violation, broken `source_files` SHA pinning, or `replaces` pointing at a non-existent prior handover.
4. **Orchestrator** validates on read before invoking the next adapter. Defense in depth.

---

## Why This Format Over Alternatives

- **vs. JSON-only:** Loses the Markdown body, which is where producers communicate nuance. Mixing structured + freeform Markdown is the established Obsidian pattern.
- **vs. provider-specific tool-call format:** Locks us to one provider. The whole point of ADR-001 is provider independence.
- **vs. database row:** Adds a service dependency. Files are debuggable, replayable, git-friendly.
- **vs. unstructured Markdown:** Allows ambiguity. Ambiguity is what we are designing against.

---

## Three-Law Readable-Code Compliance

- **Law 1:** Schema field names are descriptive (`acceptance_criteria`, `languages_declared`, not `ac`, `langs`).
- **Law 2:** Each schema section has one purpose (Identity, Routing, Lifecycle, Payload, Notes, Audit). The validator does one thing: validate.
- **Law 3:** Every field comment explains *why* it exists, not what type it is.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Strict envelope catches scope drift at the schema layer | Authoring discipline required -- agents can't just "send a message" |
| Provider-neutral by design -- adapters can be swapped | One more schema to maintain when fields evolve |
| Replayable runs (the handover trail is the full history) | Bigger files than a tool-call would be |
| Status field can't lie (BLOCKED requires actual blockers) | Schema evolution requires bump + migration plan |
| SHA-pinned `source_files` detect drift between producer and consumer | Pre-write SHA calculation adds minor latency |

---

## Schema Evolution Policy

- Patch changes (clarifications, new optional fields with safe defaults): bump `schema_version` patch digit, no migration required.
- Minor changes (new required field): bump minor digit, write migration script in `/scripts/migrate-handover-vX.Y.js`, run on all prior handovers.
- Major changes: new schema file, both versions accepted during a documented transition window.

---

## Implementation Notes

- Validator implementation: lightweight, no external dependencies beyond `ajv` (already common in Node tooling).
- A reference example handover ships at `/schemas/examples/handover-example.md`.
- Failed validation messages must name the offending field, the rule it broke, and a one-line fix suggestion.

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation (the consumers of this format)
- **ADR-002:** Memory Architecture -- Single Vault with ACL Hook (the folder this lives in)
- **ADR-004:** Phase Registry Binding and Governance (the phase IDs referenced here)
- **ADR-008 (forthcoming):** Language Scope Discipline (rules for `languages_declared`)
- **ADR-009:** Sorter Memory Routing (routes artifact writes before ACL hook; maintains QA Staging List)
- **ADR-011:** QA Event-Driven Monitoring (Report Events fired when artifact types are written)

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
