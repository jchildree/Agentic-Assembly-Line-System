# UAT Create

**Type:** Deterministic packaging process (not an LLM agent)
**Phase:** Phase 06

## Role

Fourth stage in the assembly line. Receives from QA AI: adapted test scripts, a user execution plan, and the determined delivery method. Transforms scripts to fit the chosen method, finalizes the UAT Package, and delivers it to the Owner.

Does not reason. Does not interact with the user. Script Review, Plan Creation, and Method Determination are all performed by [[entities/qa-ai|QA AI]] before handover.

## Responsibilities

- Script Update: adapts test scripts to fit the delivery method determined by QA AI
- Package Review: reviews and finalizes the complete UAT Package
- Delivery Summary: generates the Delivery Summary artifact
- Package Delivery: sends the UAT Package to the Owner

## UAT Package Contents

The UAT Package is a directory or archive delivered to the Owner. It exits the pipeline. Contents:

- Adapted test scripts
- User execution plan (produced by QA AI)
- Delivery Summary (produced by UAT Create)

## PASS / FAIL Signals

After receiving the UAT Package, the Owner sends an explicit signal via CLI or Orchestrator UI:

- [[concepts/uat-mode-policy|PASS Signal]]: triggers delivery confirmation, run archive, Owner notification
- [[concepts/uat-mode-policy|FAIL Signal]]: triggers correction loop -- QA AI analysis, Input AI updates, Build AI fixes, QA verification, UAT re-run

## Related

- [[entities/qa-ai|QA AI]] -- upstream; produces plan, scripts, and method decision
- [[entities/orchestrator|Orchestrator]] -- receives PASS/FAIL signals
- [[concepts/uat-mode-policy|UAT Mode Policy]]
- [[sources/req-004|REQ-004]]
