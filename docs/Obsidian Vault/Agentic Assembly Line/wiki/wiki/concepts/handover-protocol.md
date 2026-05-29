# Handover Protocol

**Governed by:** [[sources/adr-003|ADR-003]]

## Core Principle

The Handover is the routing signal. The Artifact is the content. They are separate files. A Handover envelope SHA-pins Artifacts in `source_files` -- it never contains content itself.

## Envelope Structure

Every Handover is a Markdown file with strict YAML frontmatter (the envelope) and a free-form Markdown body.

| Section | Key Fields |
|---------|-----------|
| Identity | `schema_version`, `run_id`, `handover_id`, `phase_id` |
| Routing | `from_agent`, `from_provider`, `to_agent`, `to_provider` |
| Lifecycle | `issued_at`, `status`, `replaces` |
| Payload | `languages_declared`, `source_files` (SHA-pinned), `acceptance_criteria` |
| Notes | `open_questions`, `blockers`, `confidence` |
| Audit | `producer_run_log`, `producer_cost_estimate_usd` |
| Web sources | `web_sources` (optional) -- URL, tier, confidence per entry |

## Status Values

| Status | Meaning |
|--------|---------|
| READY | Next agent may proceed |
| BLOCKED | Cannot proceed; `blockers` or `open_questions` required |
| RETURNED | Routing back to prior agent |
| SUPERSEDED | Replaced by a newer handover (`replaces` field) |

BLOCKED without a `blockers` or `open_questions` entry is a schema violation.

## Validation Pipeline (4 layers)

1. Producer adapter validates before writing -- bad envelope never reaches vault
2. Pre-commit hook validates every staged handover file
3. CI `validate-handover.yml` -- fails PR on schema violation or broken SHA pins
4. Orchestrator validates on read before invoking next adapter

## Immutability Rule

Once written, a Handover is append-only. Updates require a new file with `replaces: <prior_handover_id>`.

## Filename Convention

```
PHASE-{NN}-{FROM_AGENT}-TO-{TO_AGENT}-{ISO_TIMESTAMP}.md
```

## Recognized Artifact Types

Q&A Report, Question Report, Build Completion Report, Phase Status Report, UAT Report, Handover Report, Delivery Summary.

## Makeover

When [[entities/handover-subagent|Handover Subagent]] judgment check fails (Input AI response doesn't answer QA's question), the Makeover retry loop runs before any Handover is written.

## Related

- [[entities/orchestrator|Orchestrator]]
- [[concepts/memory-architecture|Memory Architecture]]
- [[sources/adr-003|ADR-003]]
