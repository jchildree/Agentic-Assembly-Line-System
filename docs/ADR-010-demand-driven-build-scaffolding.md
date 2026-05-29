# ADR-010: Demand-Driven Build Scaffolding

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-010
**Status:** PROPOSED
**Date:** 2026-05-26
**Authors:** Joseph Childree
**Affected Layers:** Build Agent · Agents

---

## Context

Build AI receives a handover from Input AI and must implement a project. The naive approach is to plan all files, folders, schemas, and database structures upfront, then create skeleton stubs before any implementation begins. This creates problems:

- Skeleton files commit prematurely to structure before requirements are fully understood.
- Stub files pollute version history and create confusion about what is complete vs placeholder.
- Upfront scaffolding based on a plan often diverges from what the implementation actually needs.
- Pre-created stubs can mislead QA into thinking more is done than it is.

The alternative -- demand-driven scaffolding -- creates each structure only at the moment a build step actually needs it.

---

## Decision

**Primary Decision:** Build AI applies Lazy Scaffolding throughout the build: no folders, files, schemas, database tables, or config files are created until the build step that produces or first uses them executes.

| Aspect | Details |
|--------|---------|
| **Folder creation** | Created only when the first file in that folder is written |
| **Schema creation** | Created only when the first model instance is written |
| **Database table creation** | Created only when the first record insert is attempted |
| **Config file creation** | Created only when the first config value is needed |
| **Any other file** | Created only when the build step that produces it executes |
| **Language scope** | All structures are created using only the languages declared in the handover `languages_declared` field (ADR-003, ADR-008) |

---

## What This Means at Plan Time

During Build Plans (REQ-002 Step 2), Build AI identifies what structures will be needed and in what order. These are noted in the build plan as future creation events. **No files, folders, or schemas are created during planning.**

The plan records:
- What structure will be needed
- Which build step will trigger its creation
- What the structure contains

The build step executes, the structure is created, the next step executes. No skeleton files are written ahead of the step that needs them.

---

## Enforcement

| Check | Rule |
|-------|------|
| Plan review | Build plan must list no creation events for plan-time itself |
| Pre-build state | Vault should contain no new stubs or empty folders before Build Builds begins |
| QA review | QA AI (REQ-003) verifies that no placeholder or stub files were created prematurely |

---

## Why This Pattern Over Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Upfront skeleton scaffolding | Premature commitment to structure; pollutes history with stubs |
| Stubs with TODO markers | TODOs accumulate and mislead QA into thinking work is ahead of where it is |
| Incremental scaffolding with optional stubs | "Optional" becomes "default" -- same problem as upfront |
| Demand-driven (this ADR) | Structure only exists when needed; history reflects real work |

---

## Consequences

| Positive | Negative |
|----------|----------|
| No placeholder pollution in version history | Build plan must explicitly track when each structure is needed |
| QA sees only real artifacts -- no stubs to misread | Build steps that depend on a structure must be sequenced correctly |
| Structure reflects actual implementation state at every point | Requires stronger sequencing discipline in the build plan |
| Language scope violations are obvious -- no stub files hide them | More complex subagent dispatch logic in Build Builds |

---

## Related ADRs

- **ADR-003:** Handover Protocol (source of `languages_declared` scope)
- **ADR-008 (forthcoming):** Language Scope Discipline
- **REQ-002:** Build AI (agent that applies this pattern)

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
