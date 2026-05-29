# UAT Mode Policy

**Governed by:** [[sources/adr-006|ADR-006]]

## Default Mode

Manual UAT is the default. Automated UAT is opt-in.

## Sign-Off

Owner (or named delegate) runs the UAT Package and sends an explicit PASS or FAIL Signal via CLI or Orchestrator UI. Report-only review and implicit completion do not constitute sign-off.

## Delegation

Owner names a delegate in `project.yaml` under `uat_delegate`. Delegate's PASS/FAIL accepted in place of Owner's. Owner-configured and Owner-accountable.

## Automated UAT Eligibility

QA AI determines automated vs manual during UAT Method Determination. Two conditions must be true:

1. Project type on the automation-eligible allowlist (or Owner set `uat_automation_eligible: true`)
2. Input AI collected confirmed tooling preference from user during requirements gathering

**Default automation-eligible types:** REST API, CLI tool, Library/SDK, Data pipeline. UI projects default manual.

## FAIL Routing

```
FAIL Signal
  -> QA AI (analyze failure notes)
  -> Input AI (update requirements)
  -> Build AI (implement fixes)
  -> QA AI (verify fixes)
  -> UAT Create (re-run if required)
```

FAIL Signal must carry: failed test IDs, observed behavior, expected behavior, severity, optional free-form notes.

## Retry Cap

After 3 FAIL loops without PASS, orchestrator notifies Owner with loop history summary. Owner decides continue or halt. Run state preserved.

## PASS Outcome

1. UAT Create generates Delivery Summary
2. UAT Create finalizes vault memory via Sorter
3. Orchestrator confirms package delivery
4. Orchestrator marks run COMPLETE, archives to `/runs/{run_id}/`
5. Owner notified

Run not marked COMPLETE until delivery confirmed.

## Related

- [[entities/uat-create|UAT Create]], [[entities/qa-ai|QA AI]], [[entities/orchestrator|Orchestrator]]
- [[sources/adr-006|ADR-006]]
