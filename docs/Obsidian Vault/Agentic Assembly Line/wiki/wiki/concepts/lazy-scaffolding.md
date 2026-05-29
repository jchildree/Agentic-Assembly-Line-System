# Lazy Scaffolding

**Governed by:** [[sources/adr-010|ADR-010]]

## Core Rule

Build AI creates files, folders, schemas, and database structures only at the moment they are needed during implementation. No skeleton generation, no stubs, no placeholder files at plan time.

## What This Means in Practice

| Structure | When Created |
|-----------|-------------|
| Folder | When first file in that folder is written |
| Schema | When first model instance is written |
| Database table | When first record insert is attempted |
| Config file | When first config value is needed |
| Any other file | When the build step that produces it executes |

Build AI still produces a full plan at the Build Plans stage -- it identifies what will be needed and in what order. Execution creates nothing until the build step that needs the artifact runs.

## Why

Upfront scaffolding generates structure based on requirements as understood at plan time. Requirements change mid-build. When they do, stubs become wrong, dead files accumulate, and cleanup costs more than the scaffolding saved. Demand-driven scaffolding produces only what is actually consumed.

## Constraint

Lazy Scaffolding does not exempt Build AI from language scope discipline. Only languages in `languages_declared` may be used regardless of scaffolding timing. See [[concepts/language-scope-discipline|Language Scope Discipline]].

## Related

- [[entities/build-ai|Build AI]]
- [[sources/adr-010|ADR-010]]
