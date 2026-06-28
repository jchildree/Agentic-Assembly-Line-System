# Risk Register

Master risk register for the Agentic Assembly Line. Source of record: `docs/Project_Proposal_Plan_AAL_v1.1.md`. ADR ratification PRs may add rows -- ADR authors are responsible for updating this register.

All rows classified 2026-06-28.

## All Risks

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R-01 | Cross-AI memory poisoning (Build writes mislead QA) | Medium | High | Write-scope discipline + ACL hook; CI scope check |
| R-02 | Infinite question loops in Input AI | Medium | Medium | Question budget per phase; timeboxed escalation |
| R-03 | Caveman compression loses information silently | Low | High | Caveman level per agent (ADR-005); originals retained in vault |
| R-04 | Phase FOCUS collision | Low | High | phase-status-skill one-FOCUS invariant; CI halt on conflict |
| R-05 | Skill drift between Claude-ITect-Skill and AAL | Medium | Medium | Version-pinned dependency (ADR-001, ADR-004) |
| R-06 | Web search hallucinations enter requirements | Medium | High | ADR-007 source citation + confidence flags |
| R-07 | Vault corruption kills all three AIs | Low | Critical | Git-tracked vault; daily snapshot tag; vault-lint pre-commit |
| R-08 | QA AI becomes lenient because it shares context | Medium | High | QA on different provider (ADR-001); private memory enforced by ACL |
| R-09 | UAT regressions across phases | Medium | Medium | UAT script versioning; regression suite re-runs prior-phase UAT on PR |
| R-10 | Owner unavailable when phase needs ratification | Medium | Low | Async approval workflow -- proposals sit in `docs/_pending/`, no timeout |
| R-11 | Doctor Who reference fatigue | Low | Cosmetic | Hard cap: one reference per output document |
| R-12 | Multi-vendor cost overrun | Medium | High | Per-run cost cap; orchestrator aborts at cap |
| R-13 | Rate-limit cascade (one provider slow blocks pipeline) | Medium | Medium | Exponential backoff per adapter; stalls over 5 min trigger Owner notification |
| R-14 | Provider API drift between releases | Medium | High | Pinned SDK versions per adapter; integration tests on minor-version bumps |
| R-15 | Cross-provider authentication leaks | Low | Critical | Credentials in environment only; pre-commit hook scans for committed keys |
| R-16 | ACL map misconfigured, all agents locked out | Low | High | ACL changes PR-reviewed by Owner; CI dry-runs hook on every change |

R-08 was strengthened -- provider diversity is now structural, not just folder-deep.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[AAL Project Overview]]
