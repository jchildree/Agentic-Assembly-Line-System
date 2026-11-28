---
id: ADR-0001
title: Skill Dispatcher for AAL Pipeline Agents
status: Accepted
date: 2026-08-25
---

# ADR-0001: Skill Dispatcher for AAL Pipeline Agents

## Status

Accepted

## Context

The AAL pipeline has three inference agents (Input AI / Gemini, Build AI / Claude,
QA AI / OpenAI). Each has a static system prompt in its adapter. A library of
productivity skills exists in `.claude/skills/` as SKILL.md files -- writing-plans,
executing-plans, tdd-guide, tdd-enforce, diagnose, systematic-debugging,
verification-before-completion, and the superpowers suite (parallel-wave-planning,
orchestrator, stitch, recursive-agentic-synthesis).

These skills are currently only accessible to Claude Code (the human-facing CLI
assistant). The agents in the pipeline never see them.

## Decision

Add a skill dispatcher module (`orchestrator/skill-dispatcher.js`) that:
1. Reads SKILL.md files from `.claude/skills/` at runtime.
2. Maps each running state (INPUT_RUNNING, BUILD_RUNNING, QA_RUNNING) to a curated
   set of skill names.
3. Returns a concatenated skill context string for a given state.

Each adapter's `createChatInterface` factory accepts an optional `skillContext`
string. When supplied, it appends the content to the static SYSTEM_PROMPT before
the agent's first turn.

The orchestrator (`orchestrator/index.js`) calls the dispatcher once per phase
transition (before invoking the agent loop) and passes the result into the adapter
factory.

## Skill-to-phase mapping (initial)

| Phase         | Skills injected                                                        |
|---------------|------------------------------------------------------------------------|
| INPUT_RUNNING | writing-plans, diagnose                                                |
| BUILD_RUNNING | writing-plans, executing-plans, tdd-guide, tdd-enforce, diagnose,     |
|               | systematic-debugging, verification-before-completion                   |
| QA_RUNNING    | diagnose, systematic-debugging, verification-before-completion         |

Superpowers skills (orchestrator, stitch, RAS, parallel-wave-planning) are NOT
injected by default -- they are Claude Code user-facing skills that require the
Workflow tool, which pipeline agents cannot call. They remain CLI-only.

## Consequences

Positive:
- Build AI gains structured guidance for planning, TDD, and verification inside
  its own loop, without the user having to prompt it.
- QA AI gets the diagnose/systematic-debugging framing to structure its skeptical
  review.
- No new infrastructure -- skill injection is a string append, not a new service.

Negative:
- System prompts grow by ~2-8KB per agent depending on how many skills are loaded.
  All three providers handle prompts this size without issue.
- Skills must be maintained as general-enough text to be useful without Claude Code
  tool access (no Glob, Grep, Read tools -- the pipeline agents use their own APIs).
- Superpowers skills are explicitly excluded -- injecting them would confuse agents
  with references to tools they cannot call.

## Excluded from scope

- Gemini and OpenAI agents calling skills as tools (function-calling wiring).
- Dynamic skill selection at runtime (agents requesting skills mid-loop).
- Versioning or caching of loaded skill content across runs.
