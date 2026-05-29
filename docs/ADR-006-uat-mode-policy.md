# ADR-006: UAT Mode Policy

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-006
**Status:** PROPOSED
**Date:** 2026-05-27
**Authors:** Joseph Childree
**Affected Layers:** Agents, Orchestration, State Machine

---

## Context

UAT Create (Phase 06) receives a QA-approved package and delivers it to the Owner for acceptance testing. Without a policy, UAT mode selection, sign-off authority, failure routing, and loop termination are undefined. This ADR establishes those rules.

---

## Decision

### Default Mode

Manual UAT is the default. Automated UAT is opt-in.

### UAT Sign-Off

Owner (or named delegate) runs the UAT package and sends an explicit PASS or FAIL signal to the orchestrator. Report-only review does not constitute sign-off. Implicit completion does not constitute sign-off.

### Delegation

The Owner may name a delegate in `/vault/{project-slug}/project.yaml` under a `uat_delegate` field. The delegate's PASS or FAIL signal is accepted in place of the Owner's. Delegation is Owner-configured and Owner-accountable. ADR-006 does not audit delegate behavior.

### Automated UAT Eligibility

QA AI determines automated vs manual UAT before handover to UAT Create. QA AI applies this policy during UAT Method Determination. Two conditions must both be true:

1. Project type appears on the automation-eligible allowlist (or Owner has opted in via `uat_automation_eligible: true` in project.yaml)
2. Input AI collected a confirmed tooling preference from the user during requirements gathering

**Default automation-eligible project types:**

| Type | Rationale |
|------|-----------|
| REST API | Endpoints are machine-callable; outputs are verifiable |
| CLI tool | Invocable with fixed args; exit codes and stdout are verifiable |
| Library / SDK | Function calls return deterministic outputs |
| Data pipeline | Input/output files are diffable |

Projects with a UI (web app, desktop app, mobile) default to manual. Owner may override per project in `project.yaml` using `uat_automation_eligible: true` (opt-in) or `uat_automation_eligible: false` (opt-out from allowlist).

### UAT FAIL Routing

A FAIL signal triggers the full correction loop:

```
UAT FAIL
  -> QA AI (analyze failure notes)
  -> Input AI (update requirements if needed)
  -> Build AI (implement fixes)
  -> QA AI (verify fixes)
  -> UAT Create (re-run UAT if required)
```

The FAIL signal must contain:

- Structured fields: failed test IDs, observed behavior, expected behavior, severity
- Free-form Owner notes (optional but encouraged)

UAT Create validates signal completeness before routing to QA AI. Incomplete signals are returned to the Owner for correction.

### UAT Retry Cap

After 3 full FAIL loops without a PASS, the orchestrator notifies the Owner with a loop history summary. The Owner decides whether to continue or halt. The run state is preserved regardless of the Owner's decision.

### UAT PASS Outcome

A PASS signal triggers the following sequence, in order:

1. UAT Create generates a delivery summary artifact in `/vault/{project-slug}/docs/`
2. UAT Create finalizes vault memory entries via Sorter (ADR-009)
3. Orchestrator confirms package delivery
4. Orchestrator marks run COMPLETE and archives to `/runs/{run_id}/`
5. Owner is notified

The run is not marked COMPLETE until package delivery is confirmed. Delivery failures retry with exponential backoff. Persistent delivery failure triggers Owner notification; PASS signal and run state are preserved.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Manual default prevents automated sign-off on projects unsuitable for automation | Full FAIL loop (QA -> Input -> Build -> QA -> UAT) is expensive per iteration |
| Structured FAIL signal gives QA AI unambiguous inputs | Delegation is Owner-configured with no audit mechanism |
| Soft retry cap preserves run state while preventing cost runaway | Delivery confirmation step adds latency to PASS resolution |
| Owner-override in project.yaml handles edge cases the allowlist misses | |

---

## Exit Criteria for ACCEPTED

1. Owner sign-off via CODEOWNERS
2. Orchestrator state machine updated to include `OWNER_UAT` pause state and PASS/FAIL routing (ADR-001 state machine diagram updated)
3. UAT Create adapter handles structured FAIL signal fields in at least one test run (proof-of-wire)

---

## Risks Introduced by This Decision

| Risk | Mitigation |
|------|------------|
| Owner sends FAIL with insufficient notes; QA AI cannot determine root cause | Structured failure fields enforce minimum data; UAT Create validates signal completeness before routing to QA AI |
| UAT loop hits soft cap because Build AI keeps reintroducing the same bug | Owner notification at cap includes loop history summary; Owner can inspect pattern and intervene |
| Named delegate signs off on UAT they did not run | Delegation is Owner-configured and Owner-accountable; outside ADR-006 scope |
| Owner sends PASS but package delivery fails | Orchestrator does not mark COMPLETE until delivery confirmed; delivery retries with exponential backoff; persistent failure notifies Owner with run state preserved |

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation -- state machine this ADR extends with OWNER_UAT state
- **ADR-003:** Handover Protocol -- envelope format UAT Create receives from QA AI
- **ADR-009:** Sorter Memory Routing -- routes UAT Create memory writes
- **ADR-011:** QA Event-Driven Monitoring -- governs QA AI invocation in the FAIL correction loop

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
