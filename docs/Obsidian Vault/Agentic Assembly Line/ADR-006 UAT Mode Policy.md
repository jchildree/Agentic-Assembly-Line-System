# ADR-006 UAT Mode Policy

**Status:** ACCEPTED
**Date:** 2026-05-27
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Agents, Orchestration, State Machine

## Context

UAT is the last gate before delivery. The system must decide who signs off, whether testing can be automated, and what happens on failure. This ADR sets the policy. Without it, the orchestrator has no defined pause-and-resume behavior at the UAT boundary.

## Decision

### Default Mode

Manual UAT is the default. Automated UAT is opt-in.

### UAT Sign-Off

Owner (or named delegate) runs the UAT package and sends an explicit PASS or FAIL signal to the orchestrator. Report-only review and implicit completion do not constitute sign-off.

### Delegation

Owner names a delegate in `project.yaml` under `uat_delegate`. Delegate's PASS/FAIL is accepted in place of Owner's. Delegation is Owner-configured and Owner-accountable.

### Automated UAT Eligibility

QA AI determines automated vs manual as part of UAT Method Determination before handover to UAT Create. Two conditions must both be true:

1. Project type is on the automation-eligible allowlist (or Owner set `uat_automation_eligible: true` in project.yaml)
2. Input AI collected a confirmed tooling preference from the user during requirements gathering

**Default automation-eligible types:**

| Type | Rationale |
|------|-----------|
| REST API | Machine-callable endpoints; verifiable outputs |
| CLI tool | Fixed args; exit codes and stdout verifiable |
| Library / SDK | Deterministic function return values |
| Data pipeline | Input/output files are diffable |

UI projects (web, desktop, mobile) default to manual. Owner overrides per project via `uat_automation_eligible` in project.yaml.

### Automated UAT Scope

Automated UAT automates test execution and result collection only. It never automates sign-off. The Owner (or named delegate) always sends an explicit PASS or FAIL signal; the orchestrator enters the `OWNER_UAT` pause state in both manual and automated modes. Green automated results never imply PASS (see PASS Signal in CONTEXT.md -- not implied by test results alone).

### UAT FAIL Routing

```text
UAT FAIL
  -> QA AI (analyze failure notes)
  -> Input AI (update requirements)
  -> Build AI (implement fixes)
  -> QA AI (verify fixes)
  -> UAT Create (re-run if required)
```

FAIL signal must contain structured fields (failed test IDs, observed behavior, expected behavior, severity) plus optional free-form Owner notes. UAT Create validates completeness before routing to QA AI.

### UAT Retry Cap

After 3 FAIL loops without PASS, orchestrator notifies Owner with loop history summary. Owner decides continue or halt. Run state preserved either way.

### UAT PASS Outcome

1. UAT Create generates delivery summary artifact in `/vault/{project-slug}/docs/`
2. UAT Create finalizes vault memory via Sorter (ADR-009)
3. Orchestrator confirms package delivery
4. Orchestrator marks run COMPLETE, archives to `/runs/{run_id}/`
5. Owner notified

Run is not marked COMPLETE until delivery confirmed. Delivery failures retry with exponential backoff; persistent failure notifies Owner with run state preserved.

## Consequences

| Positive | Negative |
|----------|----------|
| Manual default prevents automated sign-off on projects unsuitable for automation | Full FAIL loop (QA -> Input -> Build -> QA -> UAT) is expensive per iteration |
| Structured FAIL signal gives QA AI unambiguous inputs | Delegation is Owner-configured with no audit mechanism |
| Soft retry cap preserves run state while preventing cost runaway | Delivery confirmation step adds latency to PASS resolution |
| Owner-override in project.yaml handles edge cases the allowlist misses | |

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 06 P0 acceptance criterion, verified at Phase 06 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Default mode, sign-off rule, delegation, automation-eligibility conditions, FAIL routing, retry cap, and PASS outcome recorded and internally consistent.

### Wire Proof (Phase 06 P0)

1. Orchestrator state machine updated with `OWNER_UAT` pause state and PASS/FAIL routing.
2. UAT Create adapter handles structured FAIL signal fields in at least one test run.

## Risks

| Risk | Mitigation |
|------|------------|
| Owner sends FAIL with insufficient notes | Structured fields enforced; UAT Create validates before routing to QA AI |
| Loop hits soft cap from recurring Build AI bug | Loop history summary in Owner notification; Owner can inspect and intervene |
| Delegate signs off without running tests | Owner-configured, Owner-accountable; outside ADR-006 scope |
| Owner sends PASS but delivery fails | COMPLETE gated on confirmed delivery; retry with backoff; persistent failure notifies Owner |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-003 Handover Protocol]]
- [[ADR-009 Sorter Memory Routing]]
- [[ADR-011 QA Event-Driven Monitoring]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
