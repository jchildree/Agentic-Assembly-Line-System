# Agentic Assembly Line Index

**Project:** Agentic Assembly Line (AAL)
**Owner:** Joseph Childree
**Phase:** 01 -- Foundation & Governance (FOCUS as of 2026-05-28)

## Core Architecture

- [[AAL Project Overview]] -- system summary, agent table, assembly line flow
- [[AAL Orchestrator State Machine]] -- run states, adapter interface, cost reporting
- [[AAL Vault Folder Layout]] -- zone map, ACL summary (updated to match ADR-002)
- [[AAL Phase Registry]] -- current phase table, ADR impact matrix

## ADRs

- [[ADR Registry]] -- all ADRs with status (12 PROPOSED, 1 ACCEPTED, 0 Draft remaining)
- [[ADR-001 Multi-Provider Agent Federation]] -- orchestration, adapters, provider assignment
- [[ADR-001A Input AI Provider Selection]] -- Gemini, terminal loop, session compression
- [[ADR-002 Vault ACL Architecture]] -- single vault, folder zones, ACL hook
- [[ADR-003 Handover Protocol]] -- YAML envelope, artifacts, validation pipeline
- [[ADR-004 Phase Registry Governance]] -- phase lifecycle, one-FOCUS invariant
- [[ADR-005 Caveman Compression Policy per Agent]] -- compression tiers, token logging
- [[ADR-006 UAT Mode Policy]] -- manual default, PASS/FAIL signals, FAIL loop
- [[ADR-007 Web Search Policy]] -- permitted agents, source tiers, web_sources field
- [[ADR-008 Language Scope Discipline]] -- permitted_languages, BLOCKED response
- [[ADR-009 Sorter Memory Routing]] -- deterministic routing, LLM fallback
- [[ADR-010 Demand-Driven Build Scaffolding]] -- Lazy Scaffolding, no upfront stubs
- [[ADR-011 QA Event-Driven Monitoring]] -- Report Events, Staging List, Checkpoint
- [[ADR-012 Unified Cross-Provider Cost Report]] -- costEstimate shape, per-run aggregation, USD canonical

## Requirements

- [[REQ-001 Input AI]] -- gathering, review, questioning, handover, QA response
- [[REQ-002 Build AI]] -- ingest, plans, builds, Input report, completion report
- [[REQ-003 QA AI]] -- requirements review, build review, UAT script review and planning
- [[REQ-004 UAT Create]] -- deterministic packager; script update, delivery
- [[REQ-005 Memory System]] -- vault zones, Sorter paths, Auditing SubAgent

## Domain Glossary

- [[CONTEXT]] -- canonical term definitions and avoid-lists for all AAL concepts

## Patterns and Standards

- [[Three-Law Readable-Code]] -- names reveal intent, one thing, comments explain why
- [[Decision Record Pattern]] -- Owner decisions that precede and drive ADRs
- [[Phase Skill Binding]] -- how phase-status-skill connects to AAL's registry

## Governance and Risk

- [[Risk Register]] -- R-12 through R-15 from ADR-001; earlier risks in Proposal Plan

## Hooks

- [[Check-Encoding Hook]] -- blocks em-dash and smart quotes after every Write/Edit
- [[Wiki Memory Inject Hook]] -- injects this file at every session start (8KB cap)

## Wiki

- [[wiki/wiki/index]] -- full wiki index (36 pages: 8 entities, 9 concepts, 19 sources)
