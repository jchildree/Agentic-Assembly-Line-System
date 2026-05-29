# Auditing SubAgent

**Type:** LLM subagent (triggered by Sorter)

## Role

Runs after every Sorter Add and Output operation. Maintains memory quality, organization, and cross-vault consistency. Not invoked directly by agents -- always triggered as a Sorter side effect.

## Two Operation Modes

### Update Package (after Add/Update)

Triggered after a Sorter Add or Update operation.

| Component | Description |
|-----------|-------------|
| Links | Links to affected memory files |
| Change summary | Summary of what changed |
| TODO lists | Outstanding items identified by the update |
| Tags | Routing tags for the updated content |
| Related check | Checks and prompts if related updates are needed |

### Output Package (after Query)

Triggered after a Sorter Output (query result).

| Component | Description |
|-----------|-------------|
| Links | Links to source memory files |
| Output summary | Summary of the answer |
| Full answer | Complete memory content or response |
| Tags | Routing tags |
| Delivery | Packages output for correct landing (User or AI) |

## Audit Memory (Scheduled)

| Trigger | Action |
|---------|--------|
| Hourly | Cross-vault check: one vault is "Head", compared against others one at a time, then Head swaps |
| On update | Parallel stack run from the point of the update |
| Continuous | Watches Output Packages for repeated queries, errors, usage patterns |
| Continuous | Organizes memory structure based on observed usage |

## Related

- [[entities/sorter|Sorter]] -- sole trigger
- [[concepts/memory-architecture|Memory Architecture]]
- [[sources/req-005|REQ-005]]
