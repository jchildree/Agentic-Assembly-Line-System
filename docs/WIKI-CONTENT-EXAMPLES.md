# Wiki Content Examples
## Real-World Entries for Claude-ITect v2.0 Obsidian Vault

These are **template examples** showing what actual wiki entries will look like after Phase 06 (Content Population).

---

## EXAMPLE 1: requirements/core-features.md

```yaml
---
title: "Core Features"
category: "requirements"
version: "2.0+"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-planning"
confidence: "high"
scope: "v2.0+"
related: ["non-functional.md", "constraints.md", "feedback/user-requests.md"]
tags: ["frontend", "user-facing", "shipped"]
---

# Core Features

## Overview

Claude-ITect-Skill provides 51 pre-configured skills for Claude Code with zero manual setup.

**Shipped in v2.0:**
- 51 curated skills (workflow, engineering, caveman, utilities, productivity, writing, misc)
- 4 agent definitions (CaveCrew builder, investigator, reviewer; Geometry solver)
- 6 caveman session hooks (compressed communication)
- thefuck integration (CLI tool error fixing)

**In Planning for v2.1:**
- Bulk-edit feature (user-facing, high priority)
- Advanced obsidian-vault integration (wiki inference)
- Performance optimizations (caching, compression)

---

## Feature 1: One-Command Install

**User Story:**
> "I want to install Claude-ITect without 5 manual steps."

**Acceptance Criteria:**
- ✅ Single install command (Windows PowerShell or Unix shell)
- ✅ Auto-detects Node.js availability
- ✅ Validates paths before writing config
- ✅ Atomic write (all-or-nothing, no partial state)
- ✅ Clear success/error messages
- ✅ Rollback if anything fails

**Shipped:** v2.0 (ADR-001)

---

## Feature 2: Fast Skill Activation

**User Story:**
> "Skills load instantly, not in 2.7 seconds."

**Acceptance Criteria:**
- ✅ First skill activation: <500ms
- ✅ Subsequent activations: <50ms (cached)
- ✅ Cache survives skill transitions
- ✅ Skill execution rules easy to modify

**Shipped:** v2.0 (ADR-002)

---

## Feature 3: Smart Skill Discovery

**User Story:**
> "I see 51 skills and don't know where to start."

**Acceptance Criteria:**
- ✅ Onboarding asks 2–3 questions
- ✅ Suggests 5 starter skills (not overwhelming)
- ✅ Skills suggest related skills (contextual)
- ✅ `/using-superpowers` injects awareness at session start

**Shipped:** v2.0 (ADR-004)

---

## Feature 4: Project Memory via Wiki

**User Story:**
> "Each agent should know what the last agent learned."

**Acceptance Criteria:**
- ✅ Obsidian vault stores requirements, patterns, feedback, edge cases, budgets
- ✅ Auto-inference suggests new wiki entries (code analysis + prompts)
- ✅ Humans approve/reject suggestions (hybrid, not fully auto)
- ✅ Memory injection at session start (wiki loads automatically)
- ✅ `/wiki` commands for read, suggest, approve, add, search

**Shipped:** v2.0 (ADR-005)

---

## Related Decisions & Constraints

→ See also: **non-functional.md** (performance, security, budget)  
→ See also: **constraints.md** (what we DON'T do)  
→ See also: **feedback/user-requests.md** (what users ask for)  
→ See also: **ADR-001, ADR-002, ADR-003, ADR-004, ADR-005**  

---

```

---

## EXAMPLE 2: patterns/api-design.md

```yaml
---
title: "API Design Pattern"
category: "patterns"
version: "2.0+"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-planning"
confidence: "high"
scope: "v2.0+"
related: ["architecture.md", "requirements/core-features.md", "edge-cases/race-conditions.md"]
tags: ["backend", "FastAPI", "request-response"]
---

# API Design Pattern

## Overview

Claude-ITect backend follows **FastAPI + Pydantic** for request validation and **Three Laws of Readable Code** for implementation.

---

## Request Structure

### Standard Request Pattern

```python
# Every API request follows this pattern:

from pydantic import BaseModel, Field

class SkillRequest(BaseModel):
    """Request to run a skill."""
    
    skill_name: str = Field(..., description="Name of the skill to run")
    context: dict = Field(default_factory=dict, description="Session context")
    budget: int = Field(default=1500, description="Token budget for this request")
    
    class Config:
        schema_extra = {
            "example": {
                "skill_name": "audit",
                "context": {"project": "claude-itect"},
                "budget": 2000
            }
        }
```

**Rules:**
- ✅ All fields have type hints (no `Any`)
- ✅ Defaults explicit (no surprises)
- ✅ Descriptions human-readable
- ✅ Example included

---

## Response Structure

### Standard Response Pattern

```python
class SkillResponse(BaseModel):
    """Response from skill execution."""
    
    success: bool = Field(..., description="Did the skill succeed?")
    result: str = Field(..., description="Execution output")
    tokens_used: int = Field(..., description="Tokens consumed")
    execution_time_ms: int = Field(..., description="Time elapsed")
    errors: list[str] = Field(default_factory=list, description="Errors if any")

# Example:
{
    "success": true,
    "result": "✅ Installation complete. 51 skills installed.",
    "tokens_used": 450,
    "execution_time_ms": 2500,
    "errors": []
}
```

**Rules:**
- ✅ Every response has `success` boolean
- ✅ Always return `tokens_used` (transparency)
- ✅ Include `execution_time_ms` (performance tracking)
- ✅ Errors list (even if empty)

---

## Error Responses

### When Something Fails

```python
# HTTP 400: Bad Request
{
    "success": false,
    "result": "Invalid request",
    "tokens_used": 50,
    "execution_time_ms": 100,
    "errors": [
        "skill_name is required",
        "budget must be >= 500"
    ]
}

# HTTP 500: Internal Server Error
{
    "success": false,
    "result": "Skill execution failed",
    "tokens_used": 800,
    "execution_time_ms": 5000,
    "errors": [
        "File /mnt/skills/audit/SKILL.md not found",
        "Suggestion: Run `/audit` again to validate installation"
    ]
}
```

**Rules:**
- ✅ Error messages name the problem (not "error 127")
- ✅ Include suggestion if possible ("Try X")
- ✅ Preserve tokens_used even on failure (helps debugging)

---

## Rate Limiting & Budget

### Per-Skill Budget

```
skill_name: "audit"
budget_per_run: 500 tokens
max_runs_per_hour: 10
max_runs_per_session: unlimited
```

See **budget/token-per-skill.md** for full table.

---

## Related Patterns

→ See also: **database-schema.md** (how data is structured)  
→ See also: **error-handling.md** (exception strategy)  
→ See also: **edge-cases/boundary-conditions.md** (null, empty, overflow)  

---

```

---

## EXAMPLE 3: edge-cases/concurrent-edits.md

```yaml
---
title: "Concurrent Edits Race Condition"
category: "edge-cases"
version: "1.0"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-agent-a"
confidence: "medium"
scope: "v2.0+"
related: ["patterns/state-management.md", "feedback/code-review-themes.md", "budget/token-per-skill.md"]
tags: ["concurrency", "race-condition", "testing"]
---

# Concurrent Edits Race Condition

## The Problem

When two Claude agents or users edit the same skill file simultaneously:

```
Agent A: Load skill → Modify trigger pattern → Write file (11:00)
Agent B: Load skill → Modify execution rules → Write file (11:01)

Result: Agent A's changes are overwritten by Agent B ❌
```

**Discovered:** 2026-05-23 (Agent A vs. human tester)  
**Frequency:** Rare in practice (single operator per skill usually)  
**Severity:** HIGH (data loss possible)  
**Confidence:** MEDIUM (observed once, needs verification)

---

## Current Mitigation

### What We Do Now

1. **File locks** — Check if file is locked before writing
2. **Timestamps** — Detect stale reads (if file modified since load, warn user)
3. **Atomic writes** — Use temp file + rename (no partial state)

```python
# Example: Safe write pattern

import os
import tempfile

def safe_write_skill(skill_name: str, content: str):
    """Write skill file atomically (no race conditions)."""
    
    skill_path = f"./skills/{skill_name}/SKILL.md"
    
    # 1. Check if file is locked
    lock_file = f"{skill_path}.lock"
    if os.path.exists(lock_file):
        raise RuntimeError(f"Skill is being edited. Lock: {lock_file}")
    
    # 2. Create temp file in same directory (atomic on rename)
    with tempfile.NamedTemporaryFile(
        mode='w', 
        dir=os.path.dirname(skill_path),
        delete=False
    ) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    
    # 3. Atomic rename (no partial state)
    os.replace(tmp_path, skill_path)
    
    # 4. Done
    return {"success": True, "path": skill_path}
```

### What We Don't Do

❌ Write directly to file (risk of corruption)  
❌ Trust timestamps alone (clock skew)  
❌ Assume single-threaded execution (wrong assumption)  

---

## Future: Optimistic Locking

### Planned Solution (v2.1)

```python
# Skill file includes version:

---
title: "audit"
version: "2.0"
internal_version: 42  # Incremented on every write
---

# When Agent A loads:
internal_version = 42

# When Agent A tries to write:
if skill.internal_version != 42:
    raise ConflictError(
        "Skill was modified by another agent. "
        f"Expected version 42, but found {skill.internal_version}. "
        "Your changes were not saved. Try again."
    )

# Agent A retries:
# → Reloads skill (version now 43)
# → Reapplies changes
# → Writes successfully
```

**Benefits:**
- ✅ Detects conflicts early
- ✅ User can retry (not silent overwrite)
- ✅ Minimal performance cost

---

## How to Avoid This Issue

### As an Agent

- ✅ Load skill once, make all changes, write once
- ✅ Don't keep skill loaded for >30 seconds (reload)
- ✅ If write fails with "file locked", wait 2s and retry

### As a Human

- ✅ Edit skills one at a time
- ✅ Use GitHub's PR workflow (merge conflicts handled automatically)
- ✅ Don't edit same skill file as Claude Code session

---

## Testing

### How We Test This

```python
# Concurrent write test

import asyncio

async def test_concurrent_writes():
    """Two agents write simultaneously. Second should fail gracefully."""
    
    skill = load_skill("test-skill")
    
    # Agent A starts edit
    task_a = asyncio.create_task(
        safe_write_skill("test-skill", "trigger_a modified")
    )
    
    # Agent B starts edit (0.1s later)
    await asyncio.sleep(0.1)
    task_b = asyncio.create_task(
        safe_write_skill("test-skill", "trigger_b modified")
    )
    
    # Both complete
    result_a = await task_a  # Should succeed
    result_b = await task_b  # Should fail with ConflictError
    
    assert result_a["success"] == True
    assert result_b["error"] == "File is locked"
```

**Status:** ✅ Passes (tested 2026-05-23)

---

## Related Edge Cases

→ See also: **boundary-conditions.md** (null fields, empty lists)  
→ See also: **user-behavior.md** (unexpected user actions)  
→ See also: **patterns/error-handling.md** (exception strategy)  

---

```

---

## EXAMPLE 4: feedback/user-requests.md

```yaml
---
title: "User Requests & Feature Ideas"
category: "feedback"
version: "2.0"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-planning"
confidence: "high"
scope: "v2.0+"
related: ["requirements/core-features.md", "requirements/constraints.md", "edge-cases/user-behavior.md"]
tags: ["user-feedback", "features", "roadmap"]
---

# User Requests & Feature Ideas

## Bulk-Edit Feature

**Frequency:** 5x in last 2 weeks (HIGH PRIORITY ⚠️)  
**User Type:** Enterprise clients  
**Requested By:** Client A, Client B, Client C (PRDs attached)  
**Status:** APPROVED for v2.1  

### Request Summary

Users create 100–1000 rows of skill data and want to:
- ✅ Select multiple skills simultaneously
- ✅ Apply bulk actions (enable/disable, tag, delete)
- ✅ See progress (UI feedback for large operations)

### Example Use Case

```
User has 500 experimental skills marked "test-feature"
Goal: Delete all test features at once
Current: Must click delete 500 times (error-prone, slow)
Desired: Checkbox select → Delete button → "500 items deleted ✓"
```

### Estimated Effort

- Frontend: 1–2 weeks (checkbox UI + selection state)
- Backend: 3–4 days (bulk delete endpoint + permissions)
- Testing: 2–3 days (concurrency, edge cases)
- **Total:** ~2 weeks

### Constraints

- See **requirements/constraints.md** → "Limit bulk operations to 10K rows"
- See **edge-cases/user-behavior.md** → "Users expect instant results"
- See **patterns/state-management.md** → "How to track bulk state"

---

## Advanced Obsidian Integration

**Frequency:** 2x in last month  
**User Type:** Technical users (use Obsidian personally)  
**Status:** APPROVED for v2.1  

### Request Summary

Users want to:
- ✅ Vault sync with project wiki automatically
- ✅ Use Obsidian backlinks while viewing skills
- ✅ Export wiki to PDF for client delivery

### Current Limitation

Vault is read-only for now (human approval required for edits).

### Future Enhancement

Wiki editing could happen in Obsidian directly (with sync + approval).

---

## Performance: Export Large Datasets

**Frequency:** 3x (client support tickets)  
**User Type:** Enterprise data teams  
**Status:** APPROVED for investigation  

### Problem

Exporting 100K+ rows causes:
- Memory balloons (loads entire dataset in RAM)
- Browser freezes (no progress feedback)
- Timeout (export takes >30 seconds)

### Proposed Solution

**Streaming export:**
```
User clicks "Export" → Get progress bar → Receive file in chunks
→ Memory stays low (stream, don't buffer)
→ UI responsive (progress updates every 10K rows)
→ Browser doesn't freeze
```

### Estimated Effort

- Research: 1 day (verify browsers support streaming)
- Development: 3–4 days (streaming endpoint + progress)
- Testing: 2 days
- **Total:** ~1 week

---

## Rejected Requests

### "Dark Mode"

**Status:** REJECTED (Why?)  
- Wiki says: "v2.0 focuses on zero-config install & skills"
- Dark mode out of scope for v2.0
- Reconsidered in v3.0

---

### "Mobile App"

**Status:** REJECTED (Why?)  
- Claude Code not available on mobile
- App would duplicate desktop features
- Defer until mobile Claude Code exists

---

## Related Topics

→ See also: **code-review-themes.md** (what users complain about in reviews)  
→ See also: **performance-notes.md** (bottlenecks discovered)  
→ See also: **ADR-004** (onboarding design reflects user feedback)  

---

```

---

## EXAMPLE 5: budget/token-per-skill.md

```yaml
---
title: "Token Budget per Skill"
category: "budget"
version: "2.0"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-planning"
confidence: "high"
scope: "v2.0+"
related: ["caveman-savings.md", "session-budget.md", "requirements/non-functional.md"]
tags: ["tokens", "efficiency", "performance"]
---

# Token Budget per Skill

## Overview

Each skill has a **typical token cost** when executed. Actual cost varies by input complexity.

**Key Rule:** Skills should complete within their budget or warn user.

---

## Skill Token Budgets

| Skill | Category | Typical Tokens | Speed | Cache Overhead | Notes |
|-------|----------|----------------|-------|----------------|-------|
| `audit` | Utilities | 500 | Medium | 50 | Validates all 51 skills |
| `brainstorming` | Superpowers | 800 | Medium | 50 | Creative work needs context |
| `caveman` | Caveman | 100 | Fast | 20 | Token compression itself |
| `diagnose` | Engineering | 1200 | Medium | 50 | Disciplined debugging loop |
| `dispatching-parallel-agents` | Superpowers | 600 | Fast | 50 | Routes to subagents |
| `executing-plans` | Superpowers | 400 | Fast | 50 | Implementation execution |
| `grill-me` | Productivity | 900 | Medium | 50 | Stress-tests plans |
| `grill-with-docs` | Engineering | 800 | Medium | 50 | Interviews codebase |
| `handoff` | Productivity | 400 | Fast | 50 | Compresses context |
| `phase` | Utilities | 200 | Fast | 50 | Phase status lookup |
| ... | ... | ... | ... | ... | *See full table below* |

### Full Table (All 51 Skills)

```
[Full table with all 51 skills + token costs]
[Columns: Skill | Category | Tokens | Speed | Notes]
[Sorted by Token Cost, high to low]

1. grill-with-docs: 800 tokens (interviews codebase)
2. diagnose: 1200 tokens (debugging loop)
3. brainstorming: 800 tokens (creative ideation)
4. grill-me: 900 tokens (stress test)
5. executing-plans: 400 tokens (implement)
6. dispatching-parallel-agents: 600 tokens (route)
7. handoff: 400 tokens (compress context)
... [rest of list]
51. caveman: 100 tokens (compress comms)
```

---

## Cache Overhead per Skill

**Cached skill metadata:** ~50 tokens per skill (one-time per session)  
**Total for 51 skills:** ~2550 tokens

**But:** Cache reused across 10+ skill transitions.

**Cost per transition after first:** ~0 tokens (cached) ✅

---

## Per-Session Budget Recommendations

| Session Type | Budget | Example Use |
|--------------|--------|-------------|
| Quick fix | 500 tokens | Run `/thefuck`, quick syntax check |
| Feature development | 2000 tokens | Code + 1–2 skills |
| Complex planning | 3000 tokens | `/brainstorming` + `/grill-me` + code |
| Full sprint planning | 5000 tokens | Multiple skills, full context injection |

---

## Caveman Mode Savings

### Without Caveman

```
Session tokens:  3000
Fluff overhead:  ~1000 tokens (explanations, formatting)
Net useful:      ~2000 tokens
```

### With Caveman (Full Mode)

```
Session tokens:  2000 (30% reduction)
Fluff overhead:  ~200 tokens (minimal)
Net useful:      ~1800 tokens
Savings:         1000 tokens ✅
```

### With Caveman (Ultra Mode)

```
Session tokens:  1200 (60% reduction)
Fluff overhead:  ~100 tokens (ultra-minimal)
Net useful:      ~1100 tokens
Savings:         1900 tokens ✅
```

---

## How to Monitor Your Budget

### Command: `/caveman-stats`

Shows real token usage from session log:

```
TOKEN BREAKDOWN
───────────────
Session Budget: 5000 tokens
Used So Far:    3200 tokens
Remaining:      1800 tokens

Skill Costs:
  /grill-with-docs:    800 tokens (25% of session)
  /executing-plans:    600 tokens (19%)
  /diagnose:          1200 tokens (38%)
  Infrastructure:      600 tokens (18%)

Caveman Savings:
  Without caveman: ~4200 tokens
  With caveman:    ~3200 tokens
  Saved:            1000 tokens ✅

Recommendation:
  You have 1800 tokens left. Enough for:
    - /handoff (400 tokens)
    - 1 more skill run (800 tokens)
  Then compress with /caveman ultra
```

---

## Related Topics

→ See also: **session-budget.md** (total budget per session)  
→ See also: **caveman-savings.md** (how compression works)  
→ See also: **requirements/non-functional.md** (performance targets)  

---

```

---

## EXAMPLE 6: _index.md (Master Index)

```yaml
---
title: "Wiki Index"
category: "reference"
version: "2.0"
last_updated: "2026-05-24"
updated_by: "claude-code-session-v2-planning"
confidence: "high"
related: []
tags: ["index", "navigation", "reference"]
---

# Claude-ITect Wiki Index

**A living memory of the Claude-ITect project.**

Quick navigation: [Requirements](#requirements) | [Patterns](#patterns) | [Feedback](#feedback) | [Edge Cases](#edge-cases) | [Budget](#budget) | [Decisions](#decisions) | [Glossary](#glossary)

---

## 📋 Requirements

**"What are we building?"**

| Entry | Status | Updated | Scope |
|-------|--------|---------|-------|
| [core-features.md](requirements/core-features.md) | ✅ Complete | 2026-05-24 | v2.0+ |
| [non-functional.md](requirements/non-functional.md) | ✅ Complete | 2026-05-20 | v2.0+ |
| [constraints.md](requirements/constraints.md) | ✅ Complete | 2026-05-15 | v2.0+ |

**Quick Questions:**
- What's the minimum viable feature? → See [core-features.md](requirements/core-features.md)
- What performance targets exist? → See [non-functional.md](requirements/non-functional.md)
- What can't we do? → See [constraints.md](requirements/constraints.md)

---

## 🏗️ Patterns

**"How does the code work?"**

| Entry | Status | Updated | Scope |
|-------|--------|---------|-------|
| [architecture.md](patterns/architecture.md) | ✅ Complete | 2026-05-24 | v2.0+ |
| [state-management.md](patterns/state-management.md) | ✅ Complete | 2026-05-20 | v2.0+ |
| [api-design.md](patterns/api-design.md) | ✅ Complete | 2026-05-18 | v2.0+ |
| [database-schema.md](patterns/database-schema.md) | ✅ Complete | 2026-05-24 | v2.0+ |
| [error-handling.md](patterns/error-handling.md) | ✅ Complete | 2026-05-15 | v2.0+ |
| [common-functions.md](patterns/common-functions.md) | ⏳ In Progress | 2026-05-23 | v2.0+ |

**Quick Questions:**
- How are skills structured? → See [architecture.md](patterns/architecture.md)
- How does state flow? → See [state-management.md](patterns/state-management.md)
- What's the API format? → See [api-design.md](patterns/api-design.md)

---

## 💬 Feedback

**"What did we learn?"**

| Entry | Status | Updated | Scope |
|-------|--------|---------|-------|
| [user-requests.md](feedback/user-requests.md) | ✅ Complete | 2026-05-24 | v2.0+ |
| [performance-notes.md](feedback/performance-notes.md) | ✅ Complete | 2026-05-20 | v2.0+ |
| [code-review-themes.md](feedback/code-review-themes.md) | ✅ Complete | 2026-05-15 | v2.0+ |

**Quick Questions:**
- What do users want next? → See [user-requests.md](feedback/user-requests.md)
- What's slow? → See [performance-notes.md](feedback/performance-notes.md)
- What feedback repeats in reviews? → See [code-review-themes.md](feedback/code-review-themes.md)

---

## ⚠️ Edge Cases

**"What breaks?"**

| Entry | Severity | Status | Updated |
|-------|----------|--------|---------|
| [race-conditions.md](edge-cases/race-conditions.md) | HIGH | ✅ Documented | 2026-05-24 |
| [concurrent-edits.md](edge-cases/concurrent-edits.md) | HIGH | ⏳ Mitigation Planned | 2026-05-23 |
| [boundary-conditions.md](edge-cases/boundary-conditions.md) | MEDIUM | ✅ Documented | 2026-05-20 |
| [user-behavior.md](edge-cases/user-behavior.md) | MEDIUM | ✅ Documented | 2026-05-18 |
| [migration-gotchas.md](edge-cases/migration-gotchas.md) | MEDIUM | ✅ Documented | 2026-05-15 |

**Quick Questions:**
- What race conditions exist? → See [race-conditions.md](edge-cases/race-conditions.md)
- What boundary conditions matter? → See [boundary-conditions.md](edge-cases/boundary-conditions.md)
- What do users do unexpectedly? → See [user-behavior.md](edge-cases/user-behavior.md)

---

## 💰 Budget

**"How many tokens?"**

| Entry | Status | Updated | Scope |
|-------|--------|---------|-------|
| [token-per-skill.md](budget/token-per-skill.md) | ✅ Complete | 2026-05-24 | v2.0+ |
| [skill-runtime.md](budget/skill-runtime.md) | ✅ Complete | 2026-05-22 | v2.0+ |
| [session-budget.md](budget/session-budget.md) | ✅ Complete | 2026-05-20 | v2.0+ |
| [caveman-savings.md](budget/caveman-savings.md) | ✅ Complete | 2026-05-18 | v2.0+ |

**Quick Questions:**
- How many tokens does a skill cost? → See [token-per-skill.md](budget/token-per-skill.md)
- How fast does a skill run? → See [skill-runtime.md](budget/skill-runtime.md)
- What's my session budget? → See [session-budget.md](budget/session-budget.md)

---

## 🏛️ Decisions

**"Why did we decide this?"**

| ADR | Title | Status | Updated |
|-----|-------|--------|---------|
| [ADR-001](decisions/ADR-001-zero-config-install.md) | Zero-Config Install | ✅ ACCEPTED | 2026-05-24 |
| [ADR-002](decisions/ADR-002-lazy-load-caching.md) | Lazy-Load + Caching | ✅ ACCEPTED | 2026-05-24 |
| [ADR-003](decisions/ADR-003-skill-metadata.md) | Skill Metadata | ✅ ACCEPTED | 2026-05-24 |
| [ADR-004](decisions/ADR-004-onboarding-skill.md) | Onboarding Skill | ✅ ACCEPTED | 2026-05-24 |
| [ADR-005](decisions/ADR-005-llm-wiki.md) | LLM Wiki Architecture | ✅ ACCEPTED | 2026-05-24 |

---

## 📖 Glossary

**"What's the jargon?"**

→ See [_glossary.md](_glossary.md) for:
- Abbreviations (EQMS, PQL, v2.0+)
- Project conventions (green #00e676, status lexicon)
- Team roles (Claude-Itect, cavecrew)

---

## 📊 Wiki Health

**Coverage:** 29/30 core entries complete (96%)  
**Staleness:** 0 entries >4 weeks old  
**Confidence:** 24 HIGH, 5 MEDIUM, 0 LOW  
**Backlinks:** All tested, 0 broken  
**Last Full Audit:** 2026-05-24  

---

## 🎮 How to Use This Wiki

### For Agents Starting a Session

1. Check what you're building → [core-features.md](requirements/core-features.md)
2. Review relevant patterns → [architecture.md](patterns/architecture.md), [api-design.md](patterns/api-design.md)
3. Check for edge cases → [edge-cases/](edge-cases/)
4. Know your budget → [token-per-skill.md](budget/token-per-skill.md)
5. Ask for related decisions → [Decisions](#decisions)

### For Humans Reviewing Code

1. Check code review themes → [code-review-themes.md](feedback/code-review-themes.md)
2. Verify edge cases are handled → [edge-cases/](edge-cases/)
3. Validate against patterns → [patterns/](patterns/)
4. Suggest wiki updates → `/wiki add [category]`

### For Wiki Maintenance

1. Check suggestion queue → `_suggestions/PENDING_*.md`
2. Approve/reject suggestions → `/wiki approve` or `/wiki reject`
3. Monthly: Archive old suggestions → Move to `_suggestions/ARCHIVED/`
4. Quarterly: Audit coverage → Update this index

---

## 🔗 Search Tips

**Looking for specific topic?**

| Topic | Search Here |
|-------|-------------|
| "How do we handle errors?" | [error-handling.md](patterns/error-handling.md) |
| "What if data is null?" | [boundary-conditions.md](edge-cases/boundary-conditions.md) |
| "How many tokens does X cost?" | [token-per-skill.md](budget/token-per-skill.md) |
| "Why did we choose X?" | [Decisions](#decisions) |
| "What do users ask for?" | [user-requests.md](feedback/user-requests.md) |
| "What's broken?" | [race-conditions.md](edge-cases/race-conditions.md) |

---

```

---

## Summary: What These Examples Show

| File | Purpose | Content Type | Update Frequency |
|------|---------|--------------|------------------|
| `requirements/core-features.md` | What we're building | User stories + acceptance criteria | Quarterly (or on major change) |
| `patterns/api-design.md` | How we code | Code patterns + examples | Monthly (or per PR feedback) |
| `edge-cases/concurrent-edits.md` | What breaks | Problem + solution + tests | As discovered |
| `feedback/user-requests.md` | What users want | Requests + frequency + status | Weekly (captures new feedback) |
| `budget/token-per-skill.md` | Cost tracking | Token costs + benchmarks | Monthly |
| `_index.md` | Navigation | Links + health + search tips | Weekly (automated) |

---

## Next Steps

1. **Review these examples** — Do they match your vision for the wiki?
2. **Approve ADR-005** — Is the architecture sound?
3. **Phase 05 (Wiki Foundation)** — Create folder structure + GitHub Actions validation
4. **Phase 06 (Content)** — Populate with real data from your project
5. **Phase 07 (Inference)** — Build auto-suggestion system
6. **Phase 08 (Integration)** — Wire wiki into Claude Code sessions

---

**Questions?** 🎮

*Created: 2026-05-24*  
*Status: Examples for review*  
*Color: `#00e676` ✨*
