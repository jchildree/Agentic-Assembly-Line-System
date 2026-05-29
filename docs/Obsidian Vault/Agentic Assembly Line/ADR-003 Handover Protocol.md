# ADR-003 Handover Protocol

**Status:** PROPOSED
**Date:** 2026-05-25 (updated 2026-05-26)
**Affected Layers:** Orchestration - Agents - CI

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

## Key Invariant

`BLOCKED` status requires at least one entry in `blockers` or `open_questions`. Status fields cannot lie -- enforced by JSON Schema `allOf` clause.

## Recognized Artifact Types

Artifacts are the content payload -- separate files in `/vault/{project-slug}/docs/` that get SHA-pinned in `source_files`. The envelope format does not govern artifact content.

| Artifact Type | Format | Author Agent | Home Path |
|--------------|--------|-------------|-----------|
| Q&A Report | Markdown | Build AI (subagent) | `{project-slug}/docs/` |
| Question Report | Markdown | Build AI (subagent) | `{project-slug}/docs/` |
| Build Completion Report | HTML | Build AI | `{project-slug}/docs/` |
| Phase Status Report | Markdown | QA subagent | `{project-slug}/docs/` |
| UAT Report | Markdown | QA AI / UAT Create | `{project-slug}/docs/` |
| Handover Report | Markdown | Input AI or QA (handover subagent) | `{project-slug}/handover/` |

Report Events fired by Q&A Report, Question Report, Build Completion Report, and Phase Status Report writes trigger QA AI invocation (ADR-011).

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

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[AAL Vault Folder Layout]]
