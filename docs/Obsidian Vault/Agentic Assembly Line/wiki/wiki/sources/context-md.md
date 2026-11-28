# CONTEXT.md: Domain Glossary

**Source:** `CONTEXT.md` at repo root | **Last updated:** 2026-05-28

## Summary

Canonical domain glossary for AAL. Defines precise terms for all agents, memory components, handover artifacts, phases, and governance concepts. Establishes avoid-lists to prevent term drift across sessions.

## Term Groups

### Agents

Input AI, Build AI, QA AI, UAT Create (deterministic process), Sorter, Orchestrator, Handover Subagent

### Memory

Vault, Global Memory, Project Memory, Staging List, Checkpoint

### Handover and Reports

Handover, Handover Envelope, Artifact, Recognized Artifact Types (Q&A Report, Question Report, Build Completion Report, Phase Status Report, UAT Report, Handover Report, Delivery Summary), Report Event, Makeover, UAT Package

### Phases and Governance

Phase, FOCUS, Phase Registry, Lazy Scaffolding, PASS Signal, FAIL Signal

## Key Distinctions Captured

- Handover (routing signal) vs Artifact (content) -- separate files
- UAT Create is deterministic, not an LLM agent
- Makeover fires on Handover Subagent judgment failure, not schema failure
- PASS/FAIL Signals are explicit Owner CLI/UI actions, not implicit test results

## Related

- All entity and concept pages cross-reference CONTEXT.md terms


[[aal-orchestrator-state-machine]]