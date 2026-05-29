# ADR-010 Demand-Driven Build Scaffolding

**Status:** PROPOSED
**Date:** 2026-05-26
**Affected Layers:** Build Agent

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

## Considered Alternatives

| Alternative | Rejection |
|-------------|-----------|
| Stub-first (skeleton at plan time, fill during build) | Still generates structure at plan time; carries the same stale-stub risk when requirements drift mid-build |
| Full scaffold on handover receipt | Maximum stale-stub risk; generates unreviewed structure before QA has seen any output |

## Constraint

Build AI must only use languages declared in the handover envelope `languages_declared` field (ADR-003, ADR-008). Lazy Scaffolding does not exempt Build AI from this scope constraint.

---

## Related Notes

- [[ADR-003 Handover Protocol]]
- [[REQ-002 Build AI]]
