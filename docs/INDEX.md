# ADR Index -- Agentic Assembly Line

**Project:** Agentic Assembly Line (AAL)
**Maintainer:** Joseph Childree
**Last Updated:** 2026-05-26

This is the master registry of all Architectural Decision Records for AAL. Agents query this file as the entry point for ADR discovery. CI validates that the row count matches the file count in this folder.

---

## Active ADRs

| ADR     | Title                                                       | Status     | Affected Layers                  | Date       |
|---------|-------------------------------------------------------------|------------|----------------------------------|------------|
| ADR-001 | Multi-Provider Agent Federation                             | PROPOSED   | Orchestration, Agents, Memory, CI | 2026-05-25 |
| ADR-002 | Memory Architecture -- Single Vault with ACL Hook           | PROPOSED   | Memory, Orchestration, CI        | 2026-05-25 |
| ADR-003 | Handover Protocol -- Provider-Neutral Markdown Envelope     | PROPOSED   | Orchestration, Agents, CI        | 2026-05-25 |
| ADR-004 | Phase Registry Binding and Governance                       | PROPOSED   | Governance, Orchestration, CI    | 2026-05-25 |
| ADR-009 | Sorter Memory Routing                                       | PROPOSED   | Memory, Orchestration, Agents    | 2026-05-26 |
| ADR-010 | Demand-Driven Build Scaffolding                             | PROPOSED   | Build Agent, Agents              | 2026-05-26 |
| ADR-011 | QA Event-Driven Monitoring                                  | PROPOSED   | QA Agent, Orchestration, Memory  | 2026-05-26 |

## Planned / Draft ADRs

| ADR      | Title                                                      | Status     | Notes                                          |
|----------|------------------------------------------------------------|------------|------------------------------------------------|
| ADR-005  | Caveman Compression Policy per Agent                       | DRAFT      | Phase 04 gate. Author at Phase 04 kickoff.     |
| ADR-006  | UAT Mode Policy -- Manual Default, Automation Opt-In       | DRAFT      | Phase 06 gate. Owner default confirmed.        |
| ADR-007  | Web Search Policy -- Source and Confidence Rules           | DRAFT      | Phase 03 secondary gate.                       |
| ADR-008  | Language Scope Discipline -- Declaration and Enforcement   | DRAFT      | Phase 04 secondary gate.                       |
| ADR-001A | Input AI Provider Selection                                | PLANNED    | Sub-ADR of ADR-001. Locks at Phase 03 kickoff. |

---

## Rules

- All ADRs live in `/docs/`. Filename pattern: `ADR-###-[kebab-case-slug].md` with zero-padded three-digit IDs.
- Required metadata block in every file (Project, ADR ID, Status, Date, Authors, Affected Layers).
- Status values: `PROPOSED`, `ACCEPTED`, `DEPRECATED`. Nothing else.
- This INDEX is updated in the same PR as the ADR file it adds. Mismatches fail CI.
- PROPOSED to ACCEPTED transitions require Owner sign-off via CODEOWNERS.

---

## Owner

**Joseph Childree** is the sole ratification authority for ADR status promotion. Agents may propose; only the Owner accepts.

---

**Signed:** Joseph Childree
