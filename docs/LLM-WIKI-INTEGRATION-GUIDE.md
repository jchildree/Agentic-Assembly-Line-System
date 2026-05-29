# LLM Wiki Integration Guide
## How ADR-005 Works with Claude-ITect v2.0 & Existing Skills

---

## QUICK START: What's New?

**ADR-005 adds a memory layer** to Claude-ITect that persists knowledge across agent sessions.

### The Problem It Solves

```
Current State (Without Wiki):
  Agent A ends session
    ↓
  Agent B starts fresh (cold start)
    ↓
  Agent B: "What's the project again?"
    ↓
  2000 tokens wasted re-learning requirements
  20 minutes lost on ramp-up
  Poor decisions because agent doesn't know edge cases

With Wiki:
  Agent A ends session
    ↓
  Wiki inference: "Suggest edge case: concurrent edits"
    ↓
  Humans approve suggestion → merged to wiki
    ↓
  Agent B starts
    ↓
  Memory injection: Loads relevant wiki entries
    ↓
  Agent B: "I know requirements, patterns, edge cases, budget"
    ↓
  150 tokens, 5 minutes, confident start
    ↓
  Better decisions (knows historical context)
```

---

## INTEGRATION MAP: How Wiki Talks to Other Skills

```
                    ┌─────────────────────────┐
                    │   Obsidian Wiki         │
                    │   (Source of Truth)     │
                    └──────────┬──────────────┘
                               │
                ┌──────────────┼──────────────┐
                │              │              │
                ↓              ↓              ↓
        ┌────────────┐  ┌────────────┐  ┌──────────────┐
        │ /wiki      │  │ Memory     │  │ Inference    │
        │ skill      │  │ Injection  │  │ Engine       │
        │ (read,     │  │ (session   │  │ (code +      │
        │ suggest,   │  │ start)     │  │ prompt)      │
        │ approve)   │  │            │  │              │
        └─────┬──────┘  └──────┬─────┘  └──────┬───────┘
              │                │               │
              └────────┬───────┴───────────────┘
                       │
        ┌──────────────┴──────────────┐
        │                             │
        ↓                             ↓
   ┌─────────────────┐        ┌──────────────────┐
   │ grill-with-docs │        │ caveman-*        │
   │ (faster: skip   │        │ (glossary:       │
   │ schema scan)    │        │ EQMS, PQL, etc)  │
   │                 │        │                  │
   │ Saved: 1200     │        │ Saved: 50        │
   │ tokens          │        │ tokens/session   │
   └─────────────────┘        └──────────────────┘
        │                             │
        └──────────────┬──────────────┘
                       │
        ┌──────────────┴──────────────────┐
        │                                 │
        ↓                                 ↓
   ┌─────────────────────┐      ┌───────────────────┐
   │ phase-status-skill  │      │ adr-skill         │
   │                     │      │                   │
   │ Wiki feedback →     │      │ ADRs linked from  │
   │ Phase readiness     │      │ wiki/decisions/   │
   │ detection           │      │                   │
   │                     │      │ ADR impacts shown │
   │ (auto-update        │      │ via wiki/feedback │
   │  phase status)      │      │                   │
   └─────────────────────┘      └───────────────────┘
```

---

## HOW EACH SKILL USES THE WIKI

### 1. `/wiki` Skill (New — Enhanced obsidian-vault)

**What It Does:**
- Reads wiki entries on demand
- Generates suggestions from code + prompts
- Approves/rejects suggestions
- Manages suggestion queue

**Commands:**
```bash
/wiki status                      # Show suggestion queue + wiki health
/wiki read patterns/api-design    # Load a wiki entry into context
/wiki suggest                     # Generate suggestions from codebase
/wiki approve patterns/api-design # Approve & merge suggestion
/wiki reject patterns/api-design  # Reject suggestion (record why)
/wiki add requirements/features   # Manually add wiki entry
/wiki search concurrent           # Find wiki entries about "concurrent"
/wiki graph                       # Show backlinks (patterns → requirements)
```

**Example Session:**
```
> /wiki suggest

🔍 Analyzing codebase + recent sessions...

SUGGESTIONS (3)
───────────────

1️⃣ [HIGH] patterns/database-schema.md
   🔗 Source: PR#124 changed users table
   📊 Confidence: HIGH (extracted from actual schema)
   ⏱️ Last updated: 2026-05-20
   
   ✅ /wiki approve patterns/database-schema
   ❌ /wiki reject patterns/database-schema "Not relevant yet"

2️⃣ [MEDIUM] edge-cases/concurrent-edits.md
   🔗 Source: Claude session 2026-05-23 (user asked about race conditions)
   📊 Confidence: MEDIUM (inferred, needs verification)
   
   ✅ /wiki approve edge-cases/concurrent-edits
   🔄 /wiki edit edge-cases/concurrent-edits "Add example code"

3️⃣ [LOW] feedback/ui-complaints.md
   🔗 Source: Code review comment in PR#123
   📊 Confidence: LOW (single mention, may be opinion)
   
   ✅ /wiki approve feedback/ui-complaints
   ❌ /wiki reject feedback/ui-complaints "Premature"

───────────────

> /wiki approve patterns/database-schema

✅ Merged! patterns/database-schema.md updated
   Last modified: 2026-05-24
   Confidence: HIGH
   Commit: "Wiki: Updated database schema (PR#124)"
```

---

### 2. `grill-with-docs` Skill (Enhanced)

**Current Behavior:**
```
/grill-with-docs
  ↓
  Scans codebase from scratch
  ↓
  Interviews schema, functions, services
  ↓
  Builds CONTEXT.md
  ↓
  Cost: ~2000 tokens, ~5 minutes
```

**Enhanced Behavior (With Wiki):**
```
/grill-with-docs
  ↓
  Loads wiki/requirements/* (what are we building?)
  ↓
  Loads wiki/patterns/* (how does code work?)
  ↓
  Scans codebase for NEW patterns (since last grill)
  ↓
  Builds CONTEXT.md (wiki as baseline, code delta on top)
  ↓
  Suggests wiki updates: "Schema changed, edge case: null fields"
  ↓
  Cost: ~800 tokens, ~2 minutes (60% faster)
```

**Integration:**
```markdown
# CONTEXT.md (Built with Wiki)

## Requirements (from wiki/requirements/)
[Loaded from wiki instead of inferring from PRD]
- Build bulk-edit feature
- Limit to 10K rows/export
- Expect streaming UI for large datasets

## Patterns (from wiki/patterns/)
[Baseline patterns, then code diff]
+ NEW: Database schema changed (users table: added is_archived field)
+ NEW: API rate limiting added (429 responses)
- Deprecated: Old permission model (replaced with role-based)

## Edge Cases (from wiki/edge-cases/)
[Loaded directly; prevents re-discovery]
- Concurrent edits can cause race conditions
- Large exports balloon memory (stream instead)
- null values in user fields default to "Unknown"

Cost Breakdown:
  Without wiki: 2000 tokens
  With wiki:     800 tokens
  Saved:        1200 tokens (60% ✅)
```

---

### 3. `caveman-*` Skills (Compressed)

**Current Behavior:**
```
/caveman full
  ↓
  Compress communication (remove fluff)
  ↓
  Cost: ~100 tokens overhead
```

**Enhanced Behavior (With Wiki):**
```
/caveman full
  ↓
  Load wiki/_glossary.md (project abbreviations)
  ↓
  Use abbreviations: EQMS, PQL, v2.0+
  ↓
  Compress communication
  ↓
  Cost: ~50 tokens (caveman) + ~50 tokens (wiki glossary) = ~100 tokens
  ✅ No additional cost! Wiki lookups cached.
```

**Glossary Example:**
```yaml
# wiki/_glossary.md

---
title: "Project Glossary"
category: "reference"
version: "1.0"
last_updated: "2026-05-24"
confidence: "high"
---

## Abbreviations & Jargon

| Term | Expansion | Context | Example |
|------|-----------|---------|---------|
| EQMS | Electronic Quality Management System | Project name | "EQMS v2.0 launches next sprint" |
| PQL | Product Query Language | Our DSL | "PQL queries filter by field type" |
| v2.0+ | Version 2.0 or later | Versioning | "Applies to v2.0+ only" |
| ADR | Architectural Decision Record | Governance | "See ADR-003 for metadata" |
| cavecrew | Subagent crew | Agents | "Dispatch via cavecrew-builder" |

## Project Conventions

**Colors:**
- Primary: `#00e676` (green — success, primary action)
- Dimmed: `#00c853` (hover, secondary)
- Error: `#ff5252` (red — only for errors)

**Status Lexicon:**
- DORMANT, UNBLOCKED, ACTIVE, FOCUS, COMPLETE, SUPERSEDED
  (Never use: IN_PROGRESS, DONE, WIP, TODO)

**Token Budget:**
- Per skill: ~200 tokens (cached)
- Per session: ~1500 tokens (total budget)
- Caveman mode: Saves 30% tokens
```

---

### 4. `phase-status-skill` (Feedback Loop)

**Current Behavior:**
```
Phase status tracked by ADRs + manual updates
  ↓
  Only humans can change phase status
  ↓
  Risk: Phase status drifts from reality
```

**Enhanced Behavior (With Wiki):**
```
Inference engine detects:
  - wiki/feedback/user-requests.md: 5x "bulk edit" request
  - Current phase v2.0 getting heavy user feedback
  ↓
  Suggests: "v2.0 nearing completion; v2.1 prep phase UNBLOCKED"
  ↓
  Human approves via /wiki approve
  ↓
  Wiki update → Triggers phase-status-skill
  ↓
  phase-status-skill auto-updates registry:
    Phase 05 (v2.0 shipping) → FOCUS
    Phase 06 (v2.1 planning) → UNBLOCKED
  ↓
  Result: Phase status stays in sync with reality
```

**Example Phase Status Record (Auto-Generated):**
```markdown
# Phase 06 — v2.1 Features (Planning Phase)

**Project:** Claude-ITect-Skill  
**Status:** UNBLOCKED → ACTIVE (triggered by wiki feedback)  
**Transition Date:** 2026-05-24  
**Triggering Event:** Wiki feedback shows bulk-edit requests (5x in past 2 weeks)  

## Why This Transition

User feedback in wiki/feedback/user-requests.md shows strong demand for bulk-edit feature.
Phase 05 (v2.0) is FOCUS and progressing; Phase 06 (v2.1 prep) can begin planning
in parallel without blocking shipping.

## Downstream Effects

- Phase 05 (v2.0) remains FOCUS (shipping takes priority)
- Phase 06 (v2.1) moves UNBLOCKED → ACTIVE (planning begins)
- Requirement ADRs can be drafted for bulk operations

## Related Records

- wiki/feedback/user-requests.md (source of signal)
- Phase 05 Status Record
- ADR-006 (bulk operations) — to be created
```

---

### 5. `adr-skill` (Decision Linking)

**Current Behavior:**
```
ADRs stored in /docs/adr/
  ↓
  No cross-reference to user feedback or patterns
  ↓
  Risk: ADRs feel disconnected from reality
```

**Enhanced Behavior (With Wiki):**
```
ADR file links to wiki entries:

# ADR-003: Skill Metadata

## Context
[See wiki/requirements/core-features.md: "51 skills need discoverability"]

## Decision
Every skill has YAML metadata + caching

## Implementation
[See wiki/patterns/skill-metadata.md: "How metadata is stored"]

## Related Feedback
[See wiki/feedback/user-requests.md: "Discovery too hard with 51 skills"]

## Related Edge Cases
[See wiki/edge-cases/metadata-cache.md: "Cache invalidation race condition"]

Result: ADR is rooted in requirements, patterns, feedback, edge cases
  → Decision feels deliberate, not arbitrary
  → When ADR changes, humans know what breaks
```

---

## INTEGRATION TIMELINE (Updated v2.0 Phases)

### Phase 01: Diagnosis (COMPLETE ✅)

**Original:** Understand current problems  
**New:** Diagnose wiki needs too

---

### Phase 02: ADR Definition (FOCUS 🎯)

**Original:** Ratify ADR-001, 002, 003, 004  
**New:** **Also ratify ADR-005 (LLM Wiki)**

---

### Phase 03: Install Tooling (UNBLOCKED)

**Original:** Build zero-config installer  
**New:** Unchanged (parallel to wiki phases)

---

### Phase 04: Skill Loader + Caching (UNBLOCKED)

**Original:** Lazy-load skills, cache metadata  
**New:** Skill loader also loads wiki metadata for confidence levels

---

### **Phase 05: Wiki Foundation (NEW — UNBLOCKED)**

**Gating:** ADR-005 ratification  
**Timeline:** Weeks 1–2 (parallel with Phases 03–04)

**Deliverables:**
- [ ] Obsidian vault folder structure created
- [ ] Frontmatter format standardized (YAML + confidence)
- [ ] GitHub Actions validation workflow
- [ ] `/docs/wiki/STRUCTURE.md` documentation

**Success Metric:** Wiki folder ready for content

---

### **Phase 06: Wiki Content (UNBLOCKED)**

**Gating:** Phase 05 complete  
**Timeline:** Weeks 2–4

**Deliverables:**
- [ ] `requirements/*.md` from PRD
- [ ] `patterns/*.md` from codebase analysis
- [ ] `decisions/*.md` linked from /docs/adr/
- [ ] `budget/*.md` — token measurements
- [ ] `_glossary.md` — project abbreviations

**Success Metric:** 80% of wiki topics populated

---

### **Phase 07: Inference Engine (UNBLOCKED)**

**Gating:** Phase 06 ≥80% complete  
**Timeline:** Weeks 4–6

**Deliverables:**
- [ ] Code analysis tool
- [ ] Prompt analysis hook
- [ ] Suggestion generator (HIGH/MEDIUM/LOW)
- [ ] Approval workflow (`/wiki approve`, reject)
- [ ] Audit trail (_suggestions/ folder)

**Success Metric:** Auto-generates 5+ suggestions, ≥80% approved

---

### **Phase 08: Skill Integration (UNBLOCKED)**

**Gating:** Phase 07 complete  
**Timeline:** Weeks 6–8

**Deliverables:**
- [ ] `/wiki` skill commands (read, suggest, approve, add, search, graph)
- [ ] Memory injection (wiki → Claude Code sessions)
- [ ] Integration with grill-with-docs, caveman, phase-status
- [ ] Health dashboard (`/wiki status`)
- [ ] Test suite

**Success Metric:** New sessions load project memory automatically

---

### Phase 09: Onboarding Skill (UNBLOCKED — unchanged)

**Original:** Interactive first-run experience  
**New:** Can now mention wiki in onboarding:
```
🎮 Welcome! You now have:
   51 skills installed ✓
   Structured wiki for project memory ✓
   
Next: /wiki read requirements/core-features
      to learn what we're building.
```

---

### Phase 10: Integration Testing (DORMANT)

**Gating:** Phases 03–09 complete  
**New:** Also test wiki integration
- Wiki loads correctly in Claude Code sessions
- Suggestions work + approval workflow functional
- Backlinks don't break
- Inference quality ≥80% approval rate

---

### Phase 11: Release v2.0 (DORMANT)

**Gating:** Phase 10 complete  
**New:** Release notes mention wiki:
```
v2.0 Release Notes
─────────────────
✨ Zero-config install (90% faster setup)
✨ Fast skill activation (300ms first run)
✨ Project memory system (wiki + inference)
✨ Whimsical onboarding (🎮 Claude-ITects™)
```

---

## TOKEN BUDGET: Wiki + v2.0 Overall

### One-Time Costs
| Phase | Tokens | Purpose |
|-------|--------|---------|
| Install tooling | ~1200 | Build new installer + scripts |
| Skill metadata | ~1000 | Standardize all 51 skills |
| Wiki setup | ~400 | Folder structure + frontmatter |
| Wiki content | ~2000 | Manual: requirements, patterns, etc. |
| Inference engine | ~1500 | Code + prompt analysis |
| Skill integration | ~800 | /wiki commands + memory injection |
| Testing | ~400 | Integration + end-to-end tests |
| **TOTAL** | **~7300** | One-time cost to ship v2.0 |

### Per-Session Costs
| Item | Tokens | Saved? |
|------|--------|--------|
| Install time (one-time per repo) | ~50 | vs. 500 in v1 (-450 saved ✅) |
| Skill activation (per skill) | ~30 | vs. 150 in v1 (-120 saved ✅) |
| Memory injection (session start) | ~150 | N/A (new benefit) |
| Inference suggestions | ~200 | N/A (human reviews, optional) |
| Wiki queries (via /wiki read) | ~50 | vs. 200 without wiki (-150 saved ✅) |
| **NET PER SESSION** | **~150** | **+300 tokens saved ✅** |

**Conclusion:** v2.0 costs ~7300 tokens to build, then saves 300+ tokens per session. ✅

---

## REAL-WORLD EXAMPLE: Two Agents, One Wiki

### Agent A: Days 1–3 (v2.0 shipping)

```
Session 1: Build bulk-edit feature
  Memory injection: ~150 tokens
    → Loads requirements (bulk-edit requested 5x)
    → Loads patterns (how state flows)
    → Loads edge cases (10K row limit reason)
    → Loads budget (500 tokens available)
  
  Coding: ~400 tokens
  Review feedback: "Good, follows our pattern ✓"
  
  Session 1 end: /wiki add feedback "Concurrent edits are tricky,
                                      use optimistic locking"
    → Added to _suggestions/ (pending approval)

Session 2: Finalize bulk-edit, write tests
  Memory injection: ~150 tokens (same wiki entries, cached)
  
  Coding + tests: ~800 tokens
  Review feedback: "Perfect, ships with v2.0 ✓"
  
  Wiki suggestion from this session:
    "Consider caching bulk operation results (performance)"
    → Added to _suggestions/

Agent A's Wiki Contributions:
  - Concurrent edits edge case (approved ✅)
  - Bulk operation caching suggestion (pending review)
```

### Agent B: Day 4 (v2.1 planning, Agent A done)

```
Session 1: Plan v2.1 features

  Memory injection: ~150 tokens
    → Loads wiki/requirements (bulk-edit now shipped)
    → Loads wiki/feedback/user-requests (what's next?)
    → Loads wiki/edge-cases (concurrent edits learned from A)
    → Loads wiki/budget/token-per-skill (know constraints)
    → Loads Agent A's approved suggestions ✅
  
  Agent B: "I know:
    - Bulk-edit shipped (no rework)
    - Concurrent edits are tricky (won't repeat)
    - Token budget per skill (~200)
    - Users next want: export formats, permissions
    - Caching can improve performance
  "
  
  Planning: ~600 tokens
  Design: Avoids pitfalls, cites wiki/edge-cases
  
  Result:
    - No rework (learned from A's edge cases)
    - Better design (knows performance options)
    - Faster start (5 min vs. 20 min without wiki)

Agent B's Efficiency Gains:
  - Time to productivity: 20 min → 5 min (75% faster ✅)
  - Token overhead: 2000 → 600 (70% fewer ✅)
  - Design quality: Better (knows constraints)
```

### Cumulative Value

**Without Wiki (v1.0):**
- Agent A: 3 sessions × 1000 tokens = 3000 tokens
- Agent B: Ramp-up: 2000 tokens, then 3 sessions × 800 = 4400 tokens
- **Total: 9400 tokens, 10 hours of work**

**With Wiki (v2.0):**
- Agent A: 3 sessions × 700 tokens (with wiki overhead) = 2100 tokens
- Agent B: Ramp-up: 300 tokens (wiki loaded), then 3 sessions × 700 = 2400 tokens
- **Total: 4500 tokens, 6 hours of work**

**Savings: 4900 tokens (52% reduction), 4 hours gained ✅**

---

## HOW TO GET STARTED

1. **Approve ADR-005** — Team ratifies wiki architecture
2. **Create wiki structure** — `/project-wiki/` folder + GitHub Actions validation
3. **Fill core content** — Weeks 2–4 (manual: requirements, patterns)
4. **Build inference engine** — Weeks 4–6 (code + prompt analysis)
5. **Add skill integration** — Weeks 6–8 (`/wiki` commands + memory injection)
6. **Test end-to-end** — Week 9 (new agent starts with wiki loaded)
7. **Release v2.0** — Week 10 (wiki ships as core feature)

---

**Next Step:** Review ADR-005. Questions? 🎮

---

*Created: 2026-05-24*  
*Status: Ready for integration into v2.0 strategy*  
*Pairs with: ADR-001, ADR-002, ADR-003, ADR-004, ADR-005*
