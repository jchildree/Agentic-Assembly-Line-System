# Caveman Compression

**Governed by:** [[sources/adr-005|ADR-005]]

## Core Rule

All LLM inference agents use a compression tier. The tier is hard-coded in each adapter. Tier changes require an ADR-005 amendment with Owner sign-off.

## Tiers

| Tier | Behavior |
|------|----------|
| `lite` | Drop filler, pleasantries, hedging. Articles and full sentences retained. Suitable for user-facing output. |
| `full` | Drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. |
| `ultra` | Maximum compression. Telegraphic constructs. Zero filler. Internal/machine-facing output only. |

Wenyan variants are explicitly excluded.

## Agent Assignments

| Agent | Tier | Rationale |
|-------|------|-----------|
| Build AI | `ultra` | Pure internal work product; no human reads raw output |
| QA AI | `full` | Finding severity must survive compression; `ultra` risks dropping discriminating detail |
| Input AI | `lite` | Closest to user-facing; clarity outweighs savings |

## Default Tiers for Future Agents

- User-facing: `lite`
- Sparingly user-facing or multi-agent-facing: `full`

## Override Conditions (always uncompressed)

1. Handover envelope fields (ADR-003 schema)
2. Owner-facing notifications (cost cap, rate-limit stall)
3. Error and exception output to orchestrator
4. Owner-facing reports

## Token Logging (mandatory)

Every adapter invocation must emit to `/runs/{run_id}/cost-report.json`:

```json
{
  "agent": "build-ai",
  "tier": "ultra",
  "input_tokens": 1240,
  "output_tokens": 312,
  "run_id": "run-2026-05-27-001"
}
```

## Related

- [[entities/input-ai|Input AI]], [[entities/build-ai|Build AI]], [[entities/qa-ai|QA AI]]
- [[sources/adr-005|ADR-005]]
