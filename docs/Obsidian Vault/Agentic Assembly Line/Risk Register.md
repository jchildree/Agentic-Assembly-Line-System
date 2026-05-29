# Risk Register

Master risk register for the Agentic Assembly Line. Source of record: `docs/Project_Proposal_Plan_AAL_v1.1.md`. ADR ratification PRs may add rows -- ADR authors are responsible for updating this register.

## ADR-001 Risks (R-12 through R-15)

| ID | Risk | Mitigation |
|----|------|-----------|
| R-12 | Cost overrun across three vendors | Per-run cost cap; orchestrator aborts at cap |
| R-13 | Rate-limit cascade (one provider slow blocks pipeline) | Exponential backoff per adapter; stalls >5min trigger Owner notification |
| R-14 | Provider API drift between releases | Pinned SDK versions per adapter; integration tests on minor-version bumps |
| R-15 | Cross-provider authentication leaks | Credentials in environment only; pre-commit hook scans for committed keys |

## Earlier Risks (R-01 through R-11)

Defined in Project Proposal Plan AAL v1.1. Not yet transcribed here.

## Risk Classification

Not yet formally classified by likelihood/impact. Formalization deferred to Phase 03 kickoff.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[AAL Project Overview]]
