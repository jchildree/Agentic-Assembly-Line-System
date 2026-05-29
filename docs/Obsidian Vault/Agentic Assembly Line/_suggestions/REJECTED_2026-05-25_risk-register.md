---
confidence: MEDIUM
source: docs/ADR-001-orchestration-multi-provider-federation.md (Risks Introduced section, line 147-156)
suggested: 2026-05-25
topic: project/risk-register
---

# Suggestion: Risk Register Overview Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md`:

```markdown
# Risk Register

Master risk register for the Agentic Assembly Line. Sourced from Project Proposal v1.1.

ADR-001 added risks R-12 through R-15. Earlier risks (R-01 through R-11) are in the Proposal Plan.

## ADR-001 Risks (R-12 through R-15)

| ID | Risk | Mitigation |
|----|------|-----------|
| R-12 | Cost overrun across three vendors | Per-run cost cap; orchestrator aborts at cap |
| R-13 | Rate-limit cascade (one provider slow blocks pipeline) | Exponential backoff per adapter; stalls >5min trigger Owner notification |
| R-14 | Provider API drift between releases | Pinned SDK versions per adapter; integration tests on minor-version bumps |
| R-15 | Cross-provider authentication leaks | Credentials in environment only; pre-commit hook scans for committed keys |

## Risk Classification

Not yet formally classified by likelihood/impact. Will be formalized at Phase 03 kickoff.

## Source of Record

Project Proposal Plan AAL v1.1 (`docs/Project_Proposal_Plan_AAL_v1.1.md`).
Each ADR ratification PR may add rows. ADR authors are responsible for updating the master register.
```

## Why

ADR-001 explicitly references "R-12 through R-15 in the master Risk Register in the Proposal Plan." Future agents reading ADR-001 will see these references and need to know what they mean and where to find them. MEDIUM confidence -- risks R-12 through R-15 are directly quoted from ADR-001; earlier risks (R-01 through R-11) not yet read from the proposal plan, so this note covers only what is confirmed.
