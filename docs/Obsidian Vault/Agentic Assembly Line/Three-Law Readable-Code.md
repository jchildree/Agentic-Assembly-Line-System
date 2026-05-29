# Three-Law Readable-Code

Code quality standard applied to all AAL implementation code. Cited in ADR-002 and ADR-003 compliance sections as a ratification requirement.

## The Three Laws

**Law 1 -- Names reveal intent.**
No abbreviations in business logic. Full words only.
`checkWritePermitted`, `recordViolation`, `AAL_VAULT_ROOT` -- not `chkWP`, `recV`, `VR`.

**Law 2 -- One thing.**
Each function has one job. No multipurpose helpers.
`checkWritePermitted` checks. `recordWrite` records success. `recordViolation` records failure. None does two.

**Law 3 -- Comments explain why, not what.**
Comment explains the non-obvious constraint or invariant, not what `fs.readFileSync` does.
Example: "Why this hook exists: providers cannot enforce write scopes on themselves. One bad write inside the wrong folder corrupts the cross-agent contract."

## ADR Compliance Sections

Every ADR with an Implementation Notes section includes a Three-Law Readable-Code Compliance block verifying each law is met. Failing compliance blocks ratification.

## Applied In

- `vault-acl.js` (ADR-002)
- Handover schema field names (ADR-003)
- All orchestrator and adapter source files

---

## Related Notes

- [[ADR-002 Vault ACL Architecture]]
- [[ADR-003 Handover Protocol]]
