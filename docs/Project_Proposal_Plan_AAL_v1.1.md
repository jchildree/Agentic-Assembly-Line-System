# Project Proposal Plan -- Agentic Assembly Line (AAL)

**Project:** Agentic Assembly Line
**Repository:** github.com/jchildree/Agentic-Assembly-Line
**Document Type:** Project Proposal Plan
**Version:** 1.1 (Owner answers folded in; multi-provider architecture locked)
**Status:** PROPOSED
**Date:** 2026-05-25
**Author:** Joseph Childree -- Senior Software Engineer / Project Manager, Validation
**Companion Pack:** Claude-ITect-Skill v2.0 (consumed as pinned dependency, see ADR-001 + ADR-004)

---

## 1. Executive Summary

The Agentic Assembly Line (AAL) is a single system UI that is a **multi-provider**, multi-agent orchestration system that runs a software, writing, science, or engineering project end-to-end through three specialized AI agents -- Input, Build, and QA -- each on a different model provider, coordinated through a shared Obsidian vault memory substrate (the LLM Wiki) and gated by user-driven UAT.

A thin Node.js orchestrator owns the state machine. It does not run inference itself; it choreographs three provider-specific agent adapters against a single vault whose write-scopes are enforced by an ACL hook. None of the agents can step outside its lane. The Owner drives initiation, ADR ratification, and final UAT acceptance.

This version (v1.1) reflects three locked-in answers from the Owner:

1. **Heterogeneous orchestration** -- Build runs on Claude, QA runs on OpenAI, Input runs on a provider TBD (ADR-001A at Phase 03 kickoff).
2. **Separate repo** consuming Claude-ITect-Skill as a pinned dependency.
3. **Single vault, ACL-enforced** -- QA's private memory lives in `{slug}/memory/qa/`, programmatically isolated via the ADR-002 ACL hook.

ADRs 001 through 004 are drafted to `PROPOSED`. Phase 01 stays in FOCUS until they ratify.

> *Three providers, one console room. The trick isn't the providers -- it's the switches between them.*

---

## 2. Project Understanding

### 2.1 What We Are Building

A four-stage assembly line for AI-assisted software delivery, federated across providers:

| Stage | Agent / Actor   | Provider (v1.0)       | Role                                                                       |
|-------|-----------------|------------------------|----------------------------------------------------------------------------|
| 01    | **Input AI**    | TBD (ADR-001A)         | Gathers requirements, writes docs/ADRs/designs, maintains vault, asks user |
| 02    | **Build AI**    | Claude (Claude Code)   | Reads Input handover, scaffolds folders, codes per declared languages only |
| 03    | **QA AI**       | OpenAI                 | Reviews Build against Input (curmudgeon mode), files reports, gates phase  |
| 04    | **UAT Create**  | Local / scripted       | Packages user acceptance scripts, runs UAT loop, ratifies phase complete   |
| --     | **Orchestrator**| Node.js (local)        | State machine, adapter coordinator, cost reporter, vault gate              |

Cross-cutting: the Obsidian vault (the **LLM Wiki**) is the only shared state. Write-scopes are enforced by `vault-acl.js` so the QA AI's private memory truly stays private without splitting the vault.

### 2.2 What We Are NOT Building

- A generic chatbot.
- A multi-tenant SaaS. AAL operates per-project, per-repo.
- A replacement for human judgment on requirements, architecture, or release decisions.
- A new IDE. The agents run via their respective providers' clients.

### 2.3 Where AAL Sits Relative to Existing Work

**Separate repo, pinned dependency.** AAL ships as its own repository and declares `claude-itect-skill@2.0.x` as a hard requirement. Specifically AAL leans on these upstream skills as primitives:

- `obsidian-vault` (vault read/write primitive)
- `caveman` family (token compression for Build AI per ADR-005)
- `phase` / `phase-status-skill` (lifecycle governance -- adopted in full per ADR-004)
- `adr` skill family (decision capture)
- `handoff` (compact session into handover doc)
- `to-prd`, `to-issues`, `grill-with-docs` (Input AI primitives)
- `tdd`, `diagnose`, `improve-codebase-architecture` (Build / QA primitives)
- `cavecrew-builder`, `cavecrew-investigator`, `cavecrew-reviewer` (agent templates -- adapted for the Claude lane only)

### 2.4 Working Assumptions Now Locked (v1.0 → v1.1 Diff)

| Topic | v1.0 Assumption | v1.1 Decision |
|-------|-----------------|---------------|
| Agent instancing | Claude Code subagents in one session | **Multi-provider federation** (ADR-001) |
| AAL repo location | Separate repo (proposed) | **Confirmed separate, pinned dependency** (ADR-001, ADR-004) |
| QA private memory | Gitignored sibling folder | **Same vault, ACL hook enforces** (ADR-002) |
| UAT default mode | Manual default, automation opt-in | **Still working assumption** -- open in §13 |

---

## 3. Scope & Boundaries

### 3.1 In Scope (v1.0 Release)

- Three agent adapters (Input, Build, QA), each provider-specific, behind a unified interface.
- Node.js orchestrator with the run state machine, cost reporter, and adapter lifecycle.
- LLM Wiki schema and Obsidian vault layout (ADR-002 zones: `memory/{input,build,qa}/` global + `{slug}/memory/{input,build,qa}/` per-project).
- ACL hook (`vault-acl.js`) and the `.vault-acl.json` permission map.
- Handover protocol -- strict Markdown + YAML envelope validated by JSON Schema.
- UAT Create flow -- packaging, execution mode, and acceptance loop.
- Phase Registry and ADR Registry in `docs/Obsidian Vault/Agentic Assembly Line/` (ADR-013 vault-canonical).
- Validation hooks -- encoding, ADR format, INDEX sync, registry one-FOCUS invariant, handover schema.

### 3.2 Out of Scope (v1.0)

- Production deployment automation beyond CI validation.
- Non-English natural language inputs.
- Real-time multi-user collaboration on the vault.
- Telemetry / analytics services.
- AI-driven UAT (the human stays in that loop on purpose).
- MCP-based agent federation (deferred to v2.0).

### 3.3 Remaining Working Assumption

Only one assumption still un-ratified -- **UAT default mode is manual, automation opt-in per project.** See §13.

---

## 4. Stakeholders & Roles

| Role                          | Name / Actor          | Responsibility                                                               |
|-------------------------------|-----------------------|------------------------------------------------------------------------------|
| Project Owner                 | Joseph Childree       | Initiates project, ratifies ADRs, runs UAT, final acceptance                 |
| PM / Validation Lead          | Joseph Childree       | Requirements, ADRs, drawings, output review, error logging, decision storage |
| Build Engineering             | Build AI (Claude)     | Implements per Input handover, no scope creep                                |
| QA / Code Review              | QA AI (OpenAI)        | Curmudgeon review, files reports, gates transitions                          |
| Documentation                 | Input AI (TBD)        | Requirements, ADRs, designs, summaries, glossary upkeep                      |
| End User (UAT)                | Joseph Childree       | Executes UAT package, signs off pass/fail                                    |
| Orchestrator                  | Node.js process       | State machine, vault writes, cost reporting (no inference)                   |

I am not an engineer on this project. I review what the agents produce and log defects. Engineering output that ships from my desk has been validated, not authored, by me.

---

## 5. Proposed High-Level Architecture (v1.1)

```
                    ┌─────────────────────┐
   user initiates ─►│   Project Owner     │◄── UAT pass/fail
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────────────────┐
                    │   Node.js Orchestrator          │
                    │   • State machine               │
                    │   • Adapter lifecycle           │
                    │   • Cost reporter               │
                    │   • Vault gate (writes via hook)│
                    └─┬───────────┬───────────┬──────┘
                      │           │           │
                      ▼           ▼           ▼
              ┌─────────┐   ┌─────────┐   ┌─────────┐
              │ Input   │   │ Build   │   │  QA     │
              │ Adapter │   │ Adapter │   │ Adapter │
              │ (TBD    │   │ (Claude │   │ (OpenAI │
              │  prov.) │   │  Code)  │   │  API)   │
              └────┬────┘   └────┬────┘   └────┬────┘
                   │             │             │
                   └──────┬──────┴──────┬──────┘
                          │             │
                          │  filesystem-mediated handovers
                          │  (Markdown + YAML envelope, ADR-003)
                          ▼             ▼

> Layout corrected 2026-06-28 to ADR-002 zones (was the pre-ratification four-zone model). ADR-002 wins per the authoritative-source rule.

              ┌──────────────────────────────────────┐
              │  Obsidian Vault (single instance)    │
              │  ┌────────────────────────────────┐  │
              │  │ memory/input/   Input+Build write  │  │
              │  │ memory/build/   Build write         │  │
              │  │ memory/qa/      QA only (private)   │  │
              │  │ /handover/  per-phase routed   │  │
              │  └────────────────────────────────┘  │
              │       ACL hook: vault-acl.js         │
              └──────────────────────────────────────┘
```

The orchestrator is the only component that ever sets `AAL_AGENT_ID` for the ACL hook. Adapters cannot self-identify -- they receive the env var on invocation.

---

## 6. Phase Plan (v1.1)

### 6.1 Phase Registry Snapshot

| Phase | Title                                  | Status     | Gating ADRs                          | Source of Record |
|-------|----------------------------------------|------------|--------------------------------------|------------------|
| 01    | Foundation & Governance                | **FOCUS**  | --                                    | This Plan v1.1   |
| 02    | Shared Memory Substrate (LLM Wiki + ACL Hook) | DORMANT | ADR-001, ADR-002              | This Plan v1.1   |
| 03    | Input AI                               | DORMANT    | ADR-001, ADR-002, ADR-003, ADR-001A  | This Plan v1.1   |
| 04    | Build AI                               | DORMANT    | ADR-003, ADR-005, ADR-008            | This Plan v1.1   |
| 05    | QA AI                                  | DORMANT    | ADR-002, ADR-003                     | This Plan v1.1   |
| 06    | UAT Create                             | DORMANT    | ADR-006                              | This Plan v1.1   |
| 07    | Integration, Hardening, & Ratification | DORMANT    | All above                            | This Plan v1.1   |

Canonical registry at `/docs/phase-status/INDEX.md`. Impact Matrix at `/docs/phase-status/IMPACT-MATRIX.md`.

### 6.2 Phase Detail Snapshot

**Phase 01 -- Foundation & Governance (FOCUS)**
Deliverables: AAL repo skeleton, vault skeleton, `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md`, `docs/Obsidian Vault/Agentic Assembly Line/Phase Registry.md`, decision log folder, validation CI workflows, this proposal ratified, ADR-001..004 drafted to PROPOSED.
Exit: Owner ratifies ADR-001..004 to ACCEPTED. Phase 02 shows UNBLOCKED.

**Phase 02 -- Shared Memory Substrate (LLM Wiki + ACL Hook)**
Deliverables: vault folder layout per ADR-002, `vault-acl.js` hook, `.vault-acl.json` permission map, frontmatter validator, memory injector primitive, CI workflow `validate-vault-acl.yml`, glossary stub.
Exit: an end-to-end vault write/read round-trip works under the ACL hook with zero false-positives in spot-check. A simulated illegal write is correctly rejected.

**Phase 03 -- Input AI**
Deliverables: Input AI adapter (against the provider locked by ADR-001A), Phase Handover sub-flow (01.1), QA Handover sub-flow (01.2), web-search policy enforcement, question-budget enforcement.
Exit: Input AI produces a complete requirements set the Build AI can consume without ambiguity in a defined sample project. ADR-001A and ADR-007 in ACCEPTED.

**Phase 04 -- Build AI**
Deliverables: Build AI adapter (Claude), lazy scaffolding pattern, language-scope gate (ADR-008), caveman level binding (ADR-005), Input Report sub-flow (02.1), QA Report sub-flow (02.2).
Exit: Build AI produces a runnable scaffolding for the sample project using only Input-declared languages. No scope drift.

**Phase 05 -- QA AI**
Deliverables: QA AI adapter (OpenAI), private memory wired to `{slug}/memory/qa/` (ACL-enforced), UAT Report sub-flow (03.1), QA-to-Input Report sub-flow (03.2), one-FOCUS phase-gate enforcement.
Exit: QA AI returns at least one actionable report per category on the sample project with zero false positives in spot-check.

**Phase 06 -- UAT Create**
Deliverables: UAT package format, manual / automated decision branch, test script template, owner-handoff format.
Exit: A UAT package can be opened by the Owner with no additional context and executed in under fifteen minutes for the sample project. ADR-006 in ACCEPTED.

**Phase 07 -- Integration, Hardening, & Ratification**
Deliverables: end-to-end loop test, retry & escalation policy, cost-cap enforcement, observability dashboards, final demo, v1.0 tag.
Exit: One full project cycle (Input → Build → QA → UAT pass) completes without human intervention beyond UAT.

---

## 7. ADR Backlog

| ADR      | Title                                                       | Status     | Unblocks Phase(s)    |
|----------|-------------------------------------------------------------|------------|----------------------|
| ADR-001  | Multi-Provider Agent Federation                             | PROPOSED   | 02, 03, 04, 05       |
| ADR-002  | Memory Architecture -- Single Vault with ACL Hook            | PROPOSED   | 02, 03, 05           |
| ADR-003  | Handover Protocol -- Provider-Neutral Markdown Envelope      | PROPOSED   | 03, 04, 05           |
| ADR-004  | Phase Registry Binding & Governance                         | PROPOSED   | All                  |
| ADR-005  | Caveman Compression Policy per Agent                        | DRAFT      | 04                   |
| ADR-006  | UAT Mode Policy -- Manual Default, Automation Opt-In         | DRAFT      | 06                   |
| ADR-007  | Web Search Policy -- Source & Confidence Rules               | DRAFT      | 03                   |
| ADR-008  | Language Scope Discipline -- Declaration & Enforcement       | DRAFT      | 04                   |
| ADR-001A | Input AI Provider Selection (Gemini / TBD)                  | PLANNED    | 03                   |

ADR-001 through ADR-004 are **drafted and shipped in this batch**. Owner ratification is the Phase 01 exit gate.

---

## 8. Tool & Language Proposal

| Concern                | Proposed Choice                                  | Rationale (full case in ADR)             |
|------------------------|--------------------------------------------------|------------------------------------------|
| Orchestrator runtime   | Node.js                                          | Existing AAL hook stack uses Node        |
| Build AI client        | Claude Code SDK / CLI                            | Owner directive (ADR-001)                |
| QA AI client           | OpenAI API client                                | Owner directive (ADR-001)                |
| Input AI client        | TBD per ADR-001A                                 | Owner-deferred to Phase 03 kickoff       |
| Memory store           | Obsidian vault (Markdown + YAML frontmatter)     | Human-readable, git-versioned, no service|
| ACL enforcement        | `vault-acl.js` hook + JSON permission map        | Survives `git pull`; auditable           |
| Handover transport     | Markdown + YAML envelope in `/vault/handover/`   | Provider-neutral, debuggable, replayable |
| Handover validation    | JSON Schema (draft-07) + ajv                     | Lightweight, well-supported              |
| Hooks runtime          | Node.js                                          | Existing in Claude-ITect-Skill           |
| Status-bar / Windows   | PowerShell                                       | Existing in Claude-ITect-Skill           |
| CI validation          | GitHub Actions                                   | Existing in Claude-ITect-Skill           |
| Diagrams (architecture)| Excalidraw                                       | Matches `00__`-`04__` existing files     |
| Diagrams (inline)      | Mermaid                                          | Renders in GitHub + Obsidian natively    |
| Documentation          | Markdown (`.md`)                                 | Owner preference, vault-native           |
| Reviewer summaries     | HTML                                             | Owner preference                         |
| Python                 | Not introduced in v1.0                           | Add only if a future phase justifies it  |

---

## 9. Memory & Knowledge Architecture (v1.1)

The LLM Wiki specification from ADR-005 of the Claude-ITect-Skill spec is adopted **as written** for content categories. AAL adds three things:

1. **Four-zone folder layout** (see §5 diagram and ADR-002).
2. **Programmatic ACL enforcement** via `vault-acl.js` reading `.vault-acl.json`.
3. **Provider-neutral handover envelope** per ADR-003.

### 9.1 Agent Write Scopes

> Layout corrected 2026-06-28 to ADR-002 zones (was the pre-ratification four-zone model). ADR-002 wins per the authoritative-source rule.

| Agent | Write Scope | Read Scope |
|-------|-------------|------------|
| Input AI | memory/input/** + {slug}/memory/input/** + {slug}/handover/PHASE-*-INPUT-TO-*.md | memory/** + {slug}/memory/input/** + {slug}/docs/** + {slug}/handover/** |
| Build AI | memory/build/** + {slug}/memory/build/** + {slug}/handover/PHASE-*-BUILD-TO-*.md | memory/** + {slug}/memory/input/** + {slug}/memory/build/** + {slug}/docs/** + {slug}/handover/** |
| QA AI | memory/qa/** + {slug}/memory/qa/** + {slug}/docs/** + {slug}/handover/PHASE-*-QA-TO-*.md | memory/** + {slug}/memory/** + {slug}/docs/** + {slug}/handover/** |
| Orchestrator | {slug}/handover/** + _metadata.yml | ** |
Three ACL violations in one run halts the offending agent. Audit log at `/logs/vault-writes.jsonl`.

---

## 10. Risk Register (v1.1)

| # | Risk                                                                  | Likelihood | Impact | Mitigation                                                                 |
|---|-----------------------------------------------------------------------|------------|--------|----------------------------------------------------------------------------|
| 1 | Cross-AI memory poisoning (Build writes mislead QA)                   | Medium     | High   | Write-scope discipline + ACL hook; CI scope check                          |
| 2 | Infinite question loops in Input AI                                   | Medium     | Medium | Question budget per phase; timeboxed escalation                            |
| 3 | Caveman compression loses information silently                        | Low        | High   | Caveman level per agent (ADR-005); originals retained in vault             |
| 4 | Phase FOCUS collision                                                 | Low        | High   | `phase-status-skill` one-FOCUS invariant; CI halt on conflict              |
| 5 | Skill drift between Claude-ITect-Skill and AAL                        | Medium     | Medium | Version-pinned dependency (ADR-001, ADR-004)                               |
| 6 | Web search hallucinations enter requirements                          | Medium     | High   | ADR-007 source citation + confidence flags                                 |
| 7 | Vault corruption kills all three AIs                                  | Low        | Critical | Git-tracked vault; daily snapshot tag; vault-lint pre-commit              |
| 8 | QA AI becomes lenient because it shares context                       | Medium     | High   | QA on different provider (ADR-001); private memory enforced by ACL         |
| 9 | UAT regressions across phases                                         | Medium     | Medium | UAT script versioning; regression suite re-runs prior-phase UAT on PR     |
|10 | Owner unavailable when phase needs ratification                       | Medium     | Low    | Async approval workflow -- proposals sit in `/docs/_pending/`, no timeout  |
|11 | Doctor Who reference fatigue                                          | Low        | Cosmetic | Hard cap: one reference per output document                              |
|12 | **NEW -- Multi-vendor cost overrun**                                   | Medium     | High   | Per-run cost cap, surfaced before each agent invocation                    |
|13 | **NEW -- Rate-limit cascade across providers**                         | Medium     | Medium | Adapter-level exponential backoff; orchestrator stall alert > 5 min        |
|14 | **NEW -- Provider API drift / breaking change**                        | Medium     | High   | Pinned SDK versions per adapter; integration tests on minor-version bumps  |
|15 | **NEW -- Credential leakage (3 providers = 3 key sets)**               | Low        | Critical | Env vars only, never in vault; pre-commit secret scanner                  |
|16 | **NEW -- ACL map misconfigured, all agents locked out**                | Low        | High   | ACL changes PR-reviewed by Owner; CI dry-runs hook on every change         |

R-08 was strengthened -- provider diversity is now structural, not just folder-deep.

> *Risk 11 acknowledged for the record. The Doctor restrains the quips when the situation calls for it. So do we.*

---

## 11. Validation & QA Approach (My Lane)

Unchanged from v1.0. Reproduced here for completeness:

- **Requirements review** -- Did Input AI capture what the Owner actually meant?
- **ADR review** -- Three-Laws compliance, layer separation (orchestrator / agents / memory), naming, INDEX sync.
- **Drawing review** -- Architecture and flow diagrams match the ratified ADRs.
- **Output review** -- Each agent stays in its lane; scope, language, and memory write rules honored.
- **Error log** -- Defects filed to `/docs/_errors/` with proposed fix, severity, affected ADR.
- **Decision log** -- Each significant choice gets its own file in `/docs/decisions/`.

---

## 12. Decision Storage

Unchanged. Format: `/docs/decisions/DECISION-YYYY-MM-DD-[short-slug].md`. Three new entries shipped this batch:

- `DECISION-2026-05-25-orchestration-multi-provider.md`
- `DECISION-2026-05-25-repo-structure-separate.md`
- `DECISION-2026-05-25-qa-memory-vault-acl.md`

---

## 13. Open Questions for the Project Owner

Three of the four v1.0 questions are now resolved and encoded in ADR-001 through ADR-004. **One remains:**

1. **UAT Default Mode (drives ADR-006).** Confirm: manual-by-default with optional automation per project, OR automation-first with manual fallback?

**New question raised by v1.1:**

2. **Cost-cap policy (informs ADR-001).** What is the per-run hard cap in USD before the orchestrator should abort? Working assumption: **$5.00 per run** unless the Owner specifies otherwise.

Answer these two and the remaining DRAFT ADRs (005, 006, 007, 008) can be authored and the Phase 01 exit gate is one Owner ratification away.

---

## 14. Acceptance Criteria for This Proposal

- [x] Owner answered Q1, Q2, Q3 (encoded in ADR-001 through ADR-004).
- [ ] Owner answers remaining UAT-mode and cost-cap questions in §13.
- [x] Phase Registry committed at `/docs/phase-status/INDEX.md`.
- [x] Impact Matrix committed at `/docs/phase-status/IMPACT-MATRIX.md`.
- [x] ADR backlog (ADR-001..004 PROPOSED; 005..008 DRAFT) committed at `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md` (ADR-013 vault-canonical).
- [x] Decision Log entries shipped for each answered question.
- [x] Phase 01 status set to FOCUS in the registry.
- [x] Executive summary (HTML v1.1) delivered to the Owner.
- [ ] Owner ratifies ADR-001..004 (PROPOSED → ACCEPTED).
- [ ] Upon ratification: Phase 01 → COMPLETE; Phase 02 → UNBLOCKED.

---

## 15. Sign-Off

Prepared by:

**Joseph Childree**
Senior Software Engineer · Project Manager, Validation
Agentic Assembly Line -- v1.1 Proposal

---

**Document History**

| Version | Date       | Author          | Change                                                       |
|---------|------------|-----------------|--------------------------------------------------------------|
| 1.0     | 2026-05-25 | Joseph Childree | Initial draft for Owner ratification                         |
| 1.1     | 2026-05-25 | Joseph Childree | Multi-provider orchestration locked; ACL-vault locked; ADR-001..004 drafted |







