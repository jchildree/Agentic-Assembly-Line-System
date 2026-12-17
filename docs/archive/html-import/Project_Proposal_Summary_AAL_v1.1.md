  

Phase 01 — Focus Doc v1.1 — Multi-Provider Locked ADR-001..004 Proposed Owner Ratification Pending

# Agentic Assembly Line  
// v1.1 Proposal Briefing

Three providers. One vault. One UI. One orchestrator that runs no inference. The line ships when ADRs 001–004 are ratified.

Project

Agentic Assembly Line

Repo

jchildree/Agentic-Assembly-Line

Date

2026-05-25

Current Focus

Phase 01 — Foundation

Author

Joseph Childree

// What Changed Since v1.0

- Orchestration: in-session subagents → **multi-provider federation** (Claude + OpenAI + TBD)
- Memory: gitignored sibling folder → **single vault with ACL hook** enforcing per-agent scopes
- Repo structure confirmed: **separate repo**, pinned dependency on Claude-ITect-Skill
- Risk register grew by four (cost, rate limits, API drift, credential leakage)
- Phase 02 scope expanded: the ACL hook is now a real engineering deliverable
- ADR-001A (Input AI Provider) added to the backlog as PLANNED

## // Architecture at a Glance

Provider Federation v1.0

Orchestrator

Node.js · State machine · Cost reporter · No inference

Local Process

Input AI

Requirements, ADRs, designs · Locked at Phase 03 kickoff via ADR-001A

Provider TBD

Build AI

Scaffolds and codes · Caveman compression · Declared languages only

Claude

QA AI

Curmudgeon review · Private memory in /qa-only/ · Public reports in /qa-reports/

OpenAI

Memory

Single Obsidian vault · Four zones · vault-acl.js hook · Three-strike halt

Filesystem

A console with three different consoles on it — and somewhere in the middle, one set of switches that makes them all agree on which planet they're going to.

## // The Crew

Stage 01

Provider TBD

### ▸Input AI

Gathers requirements, drafts ADRs and designs, maintains the LLM Wiki. Provider locks in at Phase 03 kickoff (ADR-001A).

Stage 02 — Caveman Mode

Claude

### ▸Build AI

Reads Input handover, scaffolds lazy folders, writes the code. Hard-bound to declared languages — no scope drift on this assembly line.

Stage 03 — Curmudgeon

OpenAI

### ▸QA AI

On a different provider on purpose. Cannot inherit Build's voice. Private memory enforced by the ACL hook, not by convention.

Stage 04 — Endgame

Local / Scripted

### ▸UAT Create

Packages user-acceptance scripts (manual default, automation optional pending Q1 below), hands off to the Owner.

## // Phase Plan

01

Foundation & Governance

Focus

Gate: ADR-001..004 Ratification

02

Shared Memory Substrate (LLM Wiki + ACL Hook)

Dormant

Gate: ADR-001, ADR-002

03

Input AI

Dormant

Gate: ADR-001, ADR-002, ADR-003, ADR-001A

04

Build AI

Dormant

Gate: ADR-003, ADR-005, ADR-008

05

QA AI

Dormant

Gate: ADR-002, ADR-003

06

UAT Create

Dormant

Gate: ADR-006

07

Integration, Hardening, & Ratification

Dormant

Gate: All above

## // ADR Backlog

ADR-001

Multi-Provider Agent Federation

Proposed

Unblocks 02·03·04·05

ADR-002

Memory Architecture — Single Vault with ACL Hook

Proposed

Unblocks 02·03·05

ADR-003

Handover Protocol — Provider-Neutral Envelope

Proposed

Unblocks 03·04·05

ADR-004

Phase Registry Binding & Governance

Proposed

Unblocks all

ADR-005

Caveman Compression Policy per Agent

Draft

Unblocks 04

ADR-006

UAT Mode — Manual Default, Automation Opt-In

Draft

Unblocks 06

ADR-007

Web Search Policy — Source & Confidence Rules

Draft

Unblocks 03

ADR-008

Language Scope Discipline — Declaration & Enforcement

Draft

Unblocks 04

ADR-001A

Input AI Provider Selection

Planned

Phase 03 kickoff

## // Top Risks (Full Register in §10 of Proposal)

R-01High

Cross-AI memory poisoning

ACL hook + write-scope discipline · CI dry-run on every PR.

R-08High

QA AI inherits Build's bias

Now structural — QA runs on OpenAI, Build runs on Claude. Different provider entirely.

R-12 NEWHigh

Multi-vendor cost overrun

Per-run cost cap, surfaced before each agent invocation · Default $5.00 per run (see open Q2).

R-13 NEWMed

Rate-limit cascade across providers

Adapter-level exponential backoff · Orchestrator stall alert at 5 min.

R-14 NEWHigh

Provider API breaking changes

Pinned SDK versions per adapter · Integration tests on every minor-version bump.

R-15 NEWHigh

Credential leakage (3 key sets)

Env vars only, never in vault · Pre-commit secret scanner on every push.

## // Remaining Open Questions

Q1UAT default mode? (drives ADR-006)

Manual by default, automation opt-in per project.

Q2Per-run cost cap before the orchestrator aborts? (informs ADR-001)

$5.00 per run unless Owner specifies otherwise.

Three of four v1.0 questions are encoded in ADR-001..004. Answer these two and the DRAFT ADRs (005, 006, 007, 008) can author. Then Phase 01 is one ratification away from COMPLETE.

Prepared by

Joseph Childree

Senior Software Engineer · PM, Validation · 2026-05-25 · v1.1

ADR Batch · Awaiting Ratification