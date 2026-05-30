# ADR-010 Demand-Driven Build Scaffolding

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-26
**Affected Layers:** Build Agent

## Context

Build AI implements against requirements that change mid-build. How and when it creates files, folders, and schemas determines how much dead structure accumulates when requirements drift. This ADR sets the timing policy.

## Decision

Build AI creates files, folders, schemas, and database structures only at the moment they are needed during implementation -- never upfront. No skeleton generation, no stubs, no placeholder files at plan time. This is the Lazy Scaffolding pattern.

## Why Demand-Driven

Upfront scaffolding generates structure based on requirements as understood at plan time. Requirements change mid-build. When they do, stubs become wrong, dead files accumulate, and cleanup costs more than the scaffolding saved. Demand-driven scaffolding produces only what is actually consumed, yielding smaller diffs, cleaner git history, and no dead structure to remove.

## What Lazy Scaffolding Means in Practice

| Build Action | Demand-Driven Behavior |
|-------------|----------------------|
| Folder structure | Created when first file in that folder is written |
| Schema | Generated when first model instance is written |
| Database table | Created when first record insert is attempted |
| Config file | Written when first config value is needed |
| Initial files | Created when the build step that produces them executes |

Build AI still produces a full plan at the Build Plans stage -- identifying what will be needed and in what order -- but execution creates nothing until the build step that needs the artifact runs.

## What This Means at Plan Time

During Build Plans (REQ-002 Step 2), Build AI identifies what structures will be needed and in what order. These are noted in the build plan as future creation events. No files, folders, or schemas are created during planning.

The plan records what structure will be needed, which build step triggers its creation, and what the structure contains. The build step executes, the structure is created, the next step executes. No skeleton files are written ahead of the step that needs them.

## Enforcement

| Check | Rule |
|-------|------|
| Plan review | Build plan must list no creation events for plan-time itself |
| Pre-build state | Vault should contain no new stubs or empty folders before Build Builds begins |
| QA review | QA AI (REQ-003) verifies that no placeholder or stub files were created prematurely |

## Considered Alternatives

| Alternative | Rejection |
|-------------|-----------|
| Stub-first (skeleton at plan time, fill during build) | Still generates structure at plan time; carries the same stale-stub risk when requirements drift mid-build |
| Full scaffold on handover receipt | Maximum stale-stub risk; generates unreviewed structure before QA has seen any output |

## Consequences

| Positive | Negative |
|----------|----------|
| Smaller diffs; cleaner git history | Build AI cannot rely on a pre-built skeleton |
| No dead structure to remove when requirements change | Structure emerges incrementally -- harder to preview the whole shape upfront |
| Only consumed structure exists | |

## Constraint

Build AI must only use languages declared in the handover envelope `languages_declared` field (ADR-003, ADR-008). Lazy Scaffolding does not exempt Build AI from this scope constraint.

---

## Related Notes

- [[ADR-003 Handover Protocol]]
- [[REQ-002 Build AI]]
