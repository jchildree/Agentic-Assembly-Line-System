# ADR-005: LLM Wiki Architecture & Hybrid Memory Inference System

**Project:** Claude-ITect-Skill v2.0+  
**ADR ID:** ADR-005  
**Status:** PROPOSED → **READY FOR ACCEPTANCE**  
**Date:** 2026-05-24  
**Authors:** Claude-ITects™  
**Affected Layers:** Architecture · Workflow · Knowledge Management  

---

## CONTEXT

Claude-ITect is a powerful skill pack, but **project memory is fragmented**:
- Requirements live in PRDs
- Code patterns scatter across repos
- User feedback is ephemeral (lost after sessions)
- Edge cases get rediscovered repeatedly
- Token budgets are learned but not documented

**New Claude agents entering the project start cold.** They re-read requirements, re-analyze patterns, waste tokens re-learning what the last agent knew.

We need a **living memory system** that:
1. Captures project knowledge (requirements, patterns, feedback, edge cases, budgets)
2. Infers new insights from code + prompts automatically
3. Lets humans validate/refine suggestions (hybrid, not fully auto)
4. Lives in Obsidian vault (linked notes, versioned, human-readable)
5. Feeds back into Claude Code sessions via memory system

**This is not a chatbot memory.** It's **persistent, queryable project memory** that spans multiple agents and sessions.

---

## DECISION

### Primary Decision: Hybrid LLM Wiki in Obsidian Vault

| Aspect | Details |
|--------|---------|
| **Platform** | Obsidian vault (Markdown + links + metadata) |
| **Content** | Full project state: requirements, code patterns, user feedback, edge cases, token budgets |
| **Update Model** | Hybrid: Auto-generate suggestions → humans approve → continuous refinement |
| **Integration** | obsidian-vault skill triggers inference, feeds memory back to Claude Code sessions |
| **Memory Scope** | Projects using Claude-ITect, not generic LLM knowledge |

### Rationale

**Why Obsidian?**
- Human-readable (Markdown notes, not opaque JSON)
- Backlinks enable knowledge graph (patterns → requirements → code → feedback)
- Versionable (git-tracked, audit trail)
- Local (no external dependencies)
- Extensible (plugins, custom frontmatter)

**Why Hybrid (not fully auto)?**
- Fully auto generates noise; humans refine signal
- Hybrid respects human judgment while scaling inference
- Approval creates accountability (decisions are deliberate)
- Continuous = wiki stays fresh without maintenance burden

**Why Full Project State (not just decisions)?**
- Code patterns matter as much as decisions
- User feedback contextualizes requirements
- Edge cases prevent rework
- Token budgets prevent surprise slowdown
- Inference works better with complete context

---

## ARCHITECTURE

### High-Level Flow

```
┌─────────────────────────────────────────────────────────────────┐
│ Inference Engine (Claude Code + obsidian-vault skill)            │
└────────┬──────────────────────┬──────────────────────┬──────────┘
         │                      │                      │
         ↓                      ↓                      ↓
    Code Analysis         Prompt Analysis         Feedback Loop
    (codebase repo)       (Claude sessions)       (manual notes)
         │                      │                      │
         └──────────┬───────────┴───────────┬─────────┘
                    ↓
         ┌──────────────────────────────┐
         │ Wiki Suggestion Generator    │
         │ (Infer patterns, gaps, edge  │
         │  cases from above)           │
         └──────────┬──────────────────┘
                    ↓
         ┌──────────────────────────────┐
         │ Suggestion Queue             │
         │ (Pending human review)       │
         └──────────┬──────────────────┘
                    ↓
      ┌─────────────────────────────────┐
      │ Human Approval Loop             │
      │ (Refine, reject, merge)         │
      └──────────┬──────────────────────┘
                 ↓
      ┌──────────────────────────────────┐
      │ Obsidian Vault (Source of Truth) │
      │                                  │
      │ ├── /requirements                │
      │ ├── /patterns                    │
      │ ├── /feedback                    │
      │ ├── /edge-cases                  │
      │ ├── /budget                      │
      │ └── /glossary                    │
      └──────────┬───────────────────────┘
                 ↓
      ┌──────────────────────────────────┐
      │ Memory Injector (Claude Code)    │
      │                                  │
      │ Feeds relevant wiki entries into │
      │ session context at session start │
      └──────────────────────────────────┘
```

### Folder Structure (Obsidian Vault)

```
project-wiki/
│
├── 📋 _index.md                    ← Master index (all topics at a glance)
├── 📋 _glossary.md                 ← Project jargon + abbreviations
├── 📋 _metadata.yml                ← Wiki version, last updated, coverage %
│
├── 📁 requirements/
│   ├── _overview.md                ← "What are we building?"
│   ├── core-features.md             ← User-facing features
│   ├── non-functional.md            ← Performance, security, scalability
│   ├── constraints.md               ← What we CAN'T do
│   └── PRD-v2.1-2026-05-20.md      ← Linked PRD reference
│
├── 📁 patterns/
│   ├── _overview.md                ← "How does the code work?"
│   ├── architecture.md              ← Layer separation, services
│   ├── state-management.md          ← How state flows
│   ├── api-design.md                ← Request/response patterns
│   ├── database-schema.md           ← Tables, relationships, constraints
│   ├── error-handling.md            ← Exception strategy
│   └── common-functions.md          ← Reusable code blocks
│
├── 📁 feedback/
│   ├── _overview.md                ← "What did we learn?"
│   ├── user-requests.md            ← Feature requests (approved/rejected)
│   ├── performance-notes.md        ← Bottlenecks, optimizations tried
│   ├── code-review-themes.md       ← Recurring review comments
│   └── 2026-05-RETRO.md            ← Session retro (what went well)
│
├── 📁 edge-cases/
│   ├── _overview.md                ← "What breaks?"
│   ├── race-conditions.md          ← Known concurrency issues
│   ├── boundary-conditions.md      ← Off-by-one, empty lists, null, etc.
│   ├── user-behavior.md            ← What users do unexpectedly
│   └── migration-gotchas.md        ← How to upgrade without breaking
│
├── 📁 budget/
│   ├── _overview.md                ← "How many tokens?"
│   ├── token-per-skill.md          ← Cached overhead per skill (~200 tokens)
│   ├── skill-runtime.md            ← Execution time per skill (seconds)
│   ├── session-budget.md           ← Max tokens per session type
│   └── caveman-savings.md          ← Token savings by compression level
│
├── 📁 decisions/
│   ├── ADR-001-zero-config-install.md  ← Linked from /docs/adr/
│   ├── ADR-002-lazy-load-caching.md
│   ├── ADR-003-skill-metadata.md
│   ├── ADR-004-onboarding-skill.md
│   └── ADR-005-llm-wiki.md         ← This decision
│
└── 📁 _suggestions/
    ├── PENDING_2026-05-24.md       ← Auto-generated suggestions (not merged yet)
    ├── APPROVED_2026-05-20.md      ← Suggestions approved this week
    └── REJECTED_2026-05-15.md      ← Why certain suggestions were rejected
```

### File Frontmatter (Metadata)

Every wiki file starts with YAML frontmatter for machine parsing:

```yaml
---
title: "Core Features"
category: "requirements"
version: "2.1"
last_updated: "2026-05-24"
updated_by: "claude-code-session-xyz"
confidence: "high"              # high | medium | low (auto-inferred vs. manual)
scope: "v2.0+"                 # Applies to which project version?
related: ["non-functional.md", "ADR-003.md", "patterns/api-design.md"]
tags: ["frontend", "api", "user-facing"]
---
```

**Confidence Levels:**
- **high:** Manually written/approved by human
- **medium:** Auto-generated + manually reviewed (1-2 tweaks)
- **low:** Auto-generated, pending review (⚠️ treat as draft)

---

## INFERENCE SYSTEM (How Memory Gets Created)

### Mode 1: Code Analysis (Weekly)

**What:** Scan the codebase, extract patterns

**Triggers:** 
- `/analyze-codebase` command
- Weekly scheduled scan (GitHub Actions)
- On every PR merge

**What It Extracts:**
- Function/module signatures + docstrings
- Database schema changes
- API endpoint patterns
- Error types + handling
- State management flows
- Performance-critical sections

**Output:** Draft wiki entries in `_suggestions/PENDING_*.md`

**Example:**
```markdown
# Suggestion: Add "Database Schema" Entry

**Inferred from:** codebase scan on 2026-05-24

**Proposed Entry:** patterns/database-schema.md

**Content:**
- Tables: user, project, requirement, skill
- Foreign keys: user.id → project.user_id
- Indexes: UNIQUE(project.name), INDEX(user.email)
- Constraints: NOT NULL on critical fields

**Confidence:** HIGH (extracted directly from schema)

---

**Human Review Action:**
- ✅ Merge to patterns/database-schema.md
- 🔄 Edit first (details missing)
- ❌ Reject (out of scope)
```

### Mode 2: Prompt Analysis (Continuous)

**What:** Learn from Claude Code prompts & decisions

**Triggers:** 
- After each Claude Code session (hook)
- When users explicitly tag with `/wiki learn`

**What It Extracts:**
- Feature requests ("Build X")
- Design decisions ("Use Zustand for state")
- Workarounds ("If field is null, use default")
- Confusion points ("Spent 30 min understanding the schema")
- Performance discoveries ("Caching reduced latency by 40%")

**Output:** Draft entries in `_suggestions/PENDING_*.md`

**Example:**
```markdown
# Suggestion: Add "User Behavior" Edge Case

**Inferred from:** Claude Code session on 2026-05-23

**Session Context:** User asked to build "export as PDF" feature

**Observed Pattern:** 
- Users create 1000+ rows, then try to export
- Memory balloons (no pagination on export)
- Alternative: Stream rows to PDF incrementally

**Proposed Entry:** edge-cases/user-behavior.md

**Content:**
Users expect to export full datasets instantly. Limit: 10K rows/export.
For larger exports, use streaming + progress bar.

**Confidence:** MEDIUM (inferred from one session, needs more examples)

---

**Human Review Action:**
- ✅ Merge
- 🔄 Edit (generalize to all large exports)
- ❌ Reject (edge case not relevant yet)
```

### Mode 3: Feedback Loop (Manual + Continuous)

**What:** Humans explicitly add knowledge

**Triggers:** 
- `/wiki add` command (quick inline notes)
- "Note for future agents: X is slow" → auto-captured
- PR reviews tagged with `#wiki` comment
- Retro notes at end of sprint

**What It Captures:**
- Lessons learned ("We tried Y, didn't work")
- User feedback ("Clients asked for bulk edit")
- Performance insights ("This query is O(n²), optimize later")
- Workarounds ("Use this regex for email validation")

**Output:** Direct entries to vault OR suggestions for refinement

**Example:**
```markdown
# Explicit Wiki Note (User Added)

**Command:** `/wiki add feedback/user-requests`

**Note:** "Bulk edit feature highly requested in last 3 client calls. 
Add to roadmap for v2.1. Pattern: checkbox select + action dropdown."

**Auto-Created Entry (pending approval):**

### Bulk Edit Feature Request

**Frequency:** 3x in last 2 weeks (high priority)
**User Type:** Enterprise clients
**Proposed Solution:** Checkbox multiselect + dropdown actions
**Effort:** Medium (1 week)
**Related:** requirements/core-features.md → Feature Roadmap

---

**Human Review:** Approve → Merges to feedback/user-requests.md
```

---

## OBSIDIAN-VAULT SKILL INTEGRATION

### New Skill: `/wiki` (Enhanced obsidian-vault)

**Purpose:** Manage LLM wiki (read, suggest, approve, refine)

**Triggers:**
- `/wiki status` — Show suggestion queue + wiki health
- `/wiki read patterns/api-design` — Load a wiki entry into context
- `/wiki suggest` — Generate suggestions from codebase + recent sessions
- `/wiki approve [entry]` — Approve a suggestion → merge to vault
- `/wiki add [category]` — Manually add a wiki entry
- `/wiki search [term]` — Find related entries
- `/wiki graph` — Show backlink graph (what links to what)

**Execution Flow:**

```
User: /wiki suggest

↓

Skill loads:
  - Recent code changes (from git log)
  - Recent Claude Code prompts (from session hooks)
  - Current suggestions in _suggestions/
  - Confidence levels

↓

Skill infers:
  - New patterns from code (high confidence)
  - New feedback from prompts (medium confidence)
  - Gaps in current wiki (which categories are stale?)

↓

Skill generates suggestions:
  - "Consider adding edge case: concurrent edits"
  - "Database schema changed; patterns/database-schema.md outdated"
  - "User feedback trending: bulk operations request"

↓

Skill displays suggestions in queue:

  PENDING SUGGESTIONS (3)
  ─────────────────────
  
  1️⃣ [HIGH] patterns/database-schema.md
     Reason: Schema changed in PR#124
     Status: ⏳ Awaiting review
     Action: /wiki approve patterns/database-schema
  
  2️⃣ [MEDIUM] edge-cases/concurrent-edits.md
     Reason: Inferred from prompt: "race condition in update"
     Status: ⏳ Awaiting review
     Action: /wiki approve edge-cases/concurrent-edits
  
  3️⃣ [LOW] feedback/performance-insights.md
     Reason: Session discovered caching opportunity
     Status: ⏳ Awaiting review
     Action: /wiki approve feedback/performance-insights

User: /wiki approve patterns/database-schema

↓

Skill:
  - Merges suggestion → patterns/database-schema.md
  - Updates last_updated timestamp
  - Sets confidence: HIGH
  - Creates git commit: "Wiki: Updated database schema (PR#124)"
  - Logs to _suggestions/APPROVED_*.md

✅ patterns/database-schema.md approved and merged
```

### How Wiki Feeds Back to Claude Code

**At Session Start:**

1. Memory injector reads `_index.md` (all topics)
2. Based on user prompt, injects relevant wiki entries
3. If user mentions a feature, load `requirements/core-features.md`
4. If user touches database, load `patterns/database-schema.md`
5. If asking about token budget, load `budget/token-per-skill.md`

**Example Session Context:**

```markdown
# Project Memory (Injected at Session Start)

## Current Focus: Building bulk-edit feature

**Relevant Wiki Entries:**

### requirements/core-features.md (HIGH)
- [Content loaded here with links preserved]
- Users expect instant bulk operations on 1000+ rows
- Alternative: Streaming with progress bar

### edge-cases/user-behavior.md (MEDIUM)
- Users create large datasets, then export
- Limit: 10K rows/export for safety

### feedback/user-requests.md (HIGH)
- "Bulk edit feature" requested 3x in last 2 weeks
- Enterprise clients prioritize this

### budget/token-per-skill.md (MEDIUM)
- Bulk operations = ~500 tokens to plan
- Budget available: 2000 tokens this session

---

**Backlinks:**
→ See also: patterns/state-management.md (how to handle bulk state changes)
→ See also: ADR-003 (metadata architecture relevant to bulk operations)
```

---

## MEMORY INFERENCE RULES (When Claude Suggests Wiki Entries)

### Rule 1: Confidence Thresholds

- **HIGH confidence** (merge immediately)
  - Code changes detected (schema, API, functions)
  - Explicit user notes `/wiki add`
  - Repeated patterns (≥3 occurrences)

- **MEDIUM confidence** (require human review)
  - Inferred from 1-2 sessions
  - Code pattern detected but not explicitly called out
  - PR review feedback (might be opinion)

- **LOW confidence** (draft only, don't merge)
  - Single mention without context
  - Experimental ideas
  - Edge case mentioned once

### Rule 2: Never Overwrite Without Approval

- Suggestions go to `_suggestions/PENDING_*.md`
- Only approved suggestions merge to main vault
- Rejected suggestions stay in `_suggestions/REJECTED_*.md` (with reason)
- Humans can always see the approval audit trail

### Rule 3: Prevent Hallucination

- **Cross-check:** If suggesting an API pattern, verify it exists in code
- **Source:** Always cite the source (PR#, session date, file:line)
- **Conservative:** Better to miss a pattern than suggest something wrong
- **Ask when unsure:** If confidence < 50%, flag for human review instead of guessing

---

## INTEGRATION WITH EXISTING SKILLS

### With `grill-with-docs` Skill

**Current:** Manually interview codebase to build context  
**Enhanced:** Leverage wiki as starting point

```markdown
Before: /grill-with-docs
  → Scans codebase from scratch
  → Takes 2000+ tokens
  → Builds CONTEXT.md manually

After: /grill-with-docs (with wiki)
  → Loads wiki/patterns/* + wiki/requirements/*
  → Cross-checks against codebase
  → Updates CONTEXT.md with new patterns
  → Takes ~800 tokens (60% reduction)
```

### With `caveman-*` Skills

**Current:** Compress communication, ignore history  
**Enhanced:** Caveman mode reads wiki for abbreviations + context

```markdown
Wiki Entry: _glossary.md
──────────
EQMS = Electronic Quality Management System
PQL = Product Query Language
v2.0+ = Version 2.0 or later

Caveman Skill:
When user says "EQMS", caveman mode knows:
  → This is the project name
  → Full form is "Electronic Quality Management System"
  → v2.0+ applies (use latest patterns)
  → Saves ~50 tokens per session
```

### With `phase-status-skill`

**Current:** Track phase status via ADRs + manual updates  
**Enhanced:** Wiki feedback → Phase readiness

```markdown
If wiki/feedback/user-requests.md shows:
  → 5+ feature requests for v2.1
  → Users blocking on missing bulk operations
  → Current phase v2.0 getting feedback

Then: phase-status-skill detects readiness
  → Phase 01 (v2.0) → FOCUS
  → Phase 02 (v2.1 prep) → UNBLOCKED
  → Updates phase registry automatically
```

### With `adr` Skill

**Current:** Store decisions in /docs/adr/  
**Enhanced:** Wiki links ADRs + impact

```markdown
ADR-005: Inline in /decisions/ADR-005.md
  → Links back to requirements (why we decided this)
  → Links to patterns (how we implement it)
  → Links to feedback (user impact)
  → Links to edge-cases (what breaks if we change it)

When proposing new ADR, skill queries wiki:
  → "Does this ADR conflict with existing patterns?"
  → "Are there user feedback points against this?"
  → Prevents poor decisions
```

---

## IMPLEMENTATION PHASES

### Phase 1A: Wiki Foundation (Weeks 1–2)
**Gating:** ADR-005 ratification

**Deliverables:**
- [ ] Obsidian vault structure created (folder + frontmatter standard)
- [ ] `_index.md` + `_glossary.md` written
- [ ] `/docs/wiki/STRUCTURE.md` documents vault layout
- [ ] GitHub Actions workflow: validate frontmatter on every commit

**Success Metric:** Wiki folder structure exists, frontmatter validated

---

### Phase 1B: Manual Content (Weeks 2–4)
**Gating:** Phase 1A complete

**Deliverables:**
- [ ] `requirements/*.md` — From existing PRDs
- [ ] `patterns/*.md` — Extracted from codebase + code reviews
- [ ] `decisions/*.md` — Linked from /docs/adr/
- [ ] `budget/token-per-skill.md` — Measured overhead
- [ ] `_glossary.md` — Project jargon finalized

**Success Metric:** 80% of wiki topics have initial content

---

### Phase 1C: Inference Engine (Weeks 4–6)
**Gating:** Phase 1B ≥ 80% complete

**Deliverables:**
- [ ] Code analysis tool (scan repo, extract patterns)
- [ ] Prompt analysis hook (capture learning from sessions)
- [ ] Suggestion generator (HIGH/MEDIUM/LOW confidence)
- [ ] Approval workflow (`/wiki approve`, `/wiki reject`)
- [ ] Audit trail (_suggestions/APPROVED_ + REJECTED_)

**Success Metric:** Auto-generated 5+ suggestions, humans approve ≥80%

---

### Phase 1D: Obsidian-Vault Skill Enhancement (Weeks 6–8)
**Gating:** Phase 1C complete

**Deliverables:**
- [ ] `/wiki` command set (read, suggest, approve, add, search, graph)
- [ ] Session memory injection (feeds wiki to Claude Code)
- [ ] Backlink display (wiki/patterns → requirements)
- [ ] Health dashboard (`/wiki status`)
- [ ] Integration tests (wiki loads correctly, suggestions work)

**Success Metric:** New Claude Code sessions load project memory at start

---

### Phase 1E: Continuous Refinement (Ongoing)
**Gating:** None (continuous process)

**Activities:**
- Weekly: Review suggestion queue, approve/reject
- Daily: Capture `/wiki add` notes from users
- Monthly: Archive old suggestions, evaluate wiki coverage %
- Quarterly: Retro on wiki accuracy (confidence levels recalibrated)

---

## TOKEN BUDGET (Wiki Overhead)

### One-Time Costs
- Wiki structure setup: ~400 tokens
- Manual content creation (80% fill): ~2000 tokens
- Inference engine build: ~1500 tokens
- **Total one-time: ~3900 tokens**

### Per-Session Costs
- Memory injection (load relevant wiki entries): ~150 tokens
- Suggestion generation (analyze code + prompts): ~200 tokens
- **Total per session: ~350 tokens**

### Cost Recovery
- **With wiki:** New agent can skip re-reading requirements (saves 500 tokens)
- **Net savings per session:** 500 - 350 = **+150 tokens gained** ✅

### Caveman Compression (Wiki + Caveman Mode)
If caveman mode uses wiki glossary:
- Caveman overhead: ~100 tokens
- Wiki overhead: ~100 tokens (compressed memory)
- **Total: ~200 tokens saved vs. no wiki, no caveman** ✅

---

## SUCCESS METRICS

### Wiki Coverage
- [ ] All 6 categories (requirements, patterns, feedback, edge-cases, budget, decisions) have ≥3 entries each
- [ ] _index.md is up-to-date (searchable, linked)
- [ ] Coverage % = (# filled entries) / (# planned entries) ≥ 80%

### Memory Inference Quality
- [ ] Auto-generated suggestions: ≥80% approval rate (humans like what claude generates)
- [ ] Confidence accuracy: HIGH suggestions approved >90%, MEDIUM >70%, LOW >50%
- [ ] Zero hallucinations: No suggested facts contradict codebase

### Integration Health
- [ ] `grill-with-docs` execution time: 2000 tokens → 800 tokens (60% reduction)
- [ ] New session setup: Memory injection takes <100 tokens
- [ ] Link integrity: No broken backlinks in vault

### Team Velocity
- [ ] New Claude Code agent can start productive work in <5 minutes (wiki loaded)
- [ ] Onboarding via wiki + obsidian-vault skill: <10 minutes comprehension

---

## RISK MITIGATION

### Risk 1: Wiki Gets Stale
**Mitigation:**
- Automated stale detection: If a file not updated in 4 weeks, flag for review
- Inference engine suggests updates continuously
- Monthly cleanup: Archive outdated suggestions

### Risk 2: Hallucinated Suggestions (Claude Invents Facts)
**Mitigation:**
- Every suggestion cites source (file:line, PR#, session date)
- Code analysis ONLY extracts what exists (no inference)
- Prompt analysis marked MEDIUM/LOW confidence
- Humans always review before merge

### Risk 3: Wiki Becomes Noise (Too Many Low-Confidence Entries)
**Mitigation:**
- Suggestions go to _suggestions/ (not main vault) until approved
- LOW confidence entries don't auto-merge
- Humans can reject + explain why (audit trail)
- Monthly: Delete rejected suggestions >1 month old

### Risk 4: Backlink Maintenance Burden
**Mitigation:**
- GitHub Actions validates that related: links are correct
- Obsidian backlinks are automatic (no manual maintenance)
- Annual: Audit cross-references (one-time cost, not ongoing)

---

## OBSIDIAN PLUGIN RECOMMENDATIONS

To make wiki management easier, suggest:

| Plugin | Purpose | Why |
|--------|---------|-----|
| `Dataview` | Query wiki entries by frontmatter | List all MEDIUM confidence entries |
| `Backlinks Panel` | Visualize knowledge graph | See what links to patterns/api-design |
| `Templater` | Auto-generate suggestion format | `/wiki suggest` creates consistent entries |
| `Git` | Track wiki history | Audit trail of approvals |
| `Excalidraw` | Draw architecture diagrams | Visualize patterns inline |

---

## EXAMPLE: How Wiki Unblocks Future Work

### Scenario: New Claude-ITect Agent Starts

**Before Wiki:**
```
Agent: "What should I build?"
User: "Bulk edit feature"

Agent: Spends 2000 tokens reading requirements, code, past decisions
Agent: Takes 20 minutes to understand why exports are limited to 10K rows
Agent: Asks questions: "Why this limit?" (wastes time)
Agent: Starts coding without understanding state management pattern
Agent: Gets code review: "This doesn't match our pattern"
Agent: Reworks code (waste)

Total: 4000+ tokens, 1 hour lost
```

**With Wiki:**
```
Agent: "What should I build?"
User: "Bulk edit feature"

Memory Injection → Loads wiki/requirements/core-features.md (bulk edit request)
                → Loads wiki/edge-cases/user-behavior.md (10K row limit reason)
                → Loads wiki/patterns/state-management.md (how we do updates)
                → Loads wiki/feedback/user-requests.md (3x requests, high priority)

Agent: Immediately understands:
  - Bulk edit is high-priority feature
  - Why 10K limit exists (memory balloons on export)
  - How state flows in the codebase
  - Users expect instant results (design for streaming UI)

Agent: Starts with correct pattern, no rework
Agent: Code review passes (follows established pattern)

Total: 1500 tokens, 15 minutes (60% reduction)
```

---

## RELATED DECISIONS

- **ADR-002:** Lazy-load + session cache (wiki uses same caching pattern)
- **ADR-004:** Onboarding skill (can explain "here's our wiki")
- **phase-status-skill:** Wiki feedback → phase readiness detection
- **adr-skill:** ADRs linked from wiki/decisions/

---

## FINAL ACCEPTANCE CRITERIA

Before ADR-005 moves to ACCEPTED:

- [ ] Obsidian vault folder structure clear (7 categories defined)
- [ ] Frontmatter format standardized (YAML with confidence levels)
- [ ] Inference rules documented (when to suggest, when to ask)
- [ ] Integration with 5+ existing skills mapped out
- [ ] One-time + per-session token costs modeled
- [ ] Risk mitigation for stale wiki, hallucinations, noise
- [ ] Success metrics quantified (coverage %, approval rate, velocity gains)
- [ ] Implementation phases phased (can do incrementally)
- [ ] Team agrees: wiki is source of truth for project memory

---

**Version:** 1.0  
**Status:** PROPOSED → Ready for team review  
**Related:** ADR-001, ADR-002, ADR-003, ADR-004  
**Next Step:** Team ratification → Phase 1A (Wiki Foundation)  

🎮 **This is how Claude-ITect agents remember. Together.**

