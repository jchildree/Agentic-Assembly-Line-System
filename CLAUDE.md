# Agentic Assembly Line -- Project Instructions

Project-specific guidance for Claude Code. Global rules live in `~/.claude/CLAUDE.md`.
Domain terms and avoid-lists are in `CONTEXT.md`. Wiki index is injected at session start.

---

## What This Repo Is

A three-agent software delivery pipeline. Specialist agents run on separate LLM providers and
exchange work through filesystem-mediated Handover envelopes. No in-process state crosses
provider boundaries. A thin Node.js Orchestrator (state machine) coordinates invocations;
it does not perform inference.

Pipeline order:

```
Input AI (Gemini) -> Build AI (Claude/Anthropic) -> QA AI (OpenAI) -> UAT Create (deterministic)
```

Canonical vocabulary is in `CONTEXT.md`. Read it before naming anything. The avoid-lists there
are enforced -- do not use the listed synonyms.

---

## Repository Layout

```
.audit/                  Skill audit pipeline (manual-run, rate-limit-safe)
.claude/                 Claude Code project config, hooks, and 54 skills
  hooks/                 SessionStart / UserPromptSubmit / PostToolUse hooks
  skills/                Skill .md files (~54 total)
  settings.json          Project-level hook wiring (note: contains stale Windows paths)
.github/workflows/       CI: handover validation, project YAML validation, disabled skill audit
adapters/                Multi-provider chat adapters (Claude, Gemini, OpenAI, stub, UAT)
cli/                     CLI entry point (start, status, resume, uat-pass, uat-fail, raise-cap)
config/                  Pricing rates per provider, signal enums
docs/                    Architecture specs, ADRs, phase status, agent domain docs (136 .md files)
hooks/                   Vault ACL enforcement (vault-acl.js)
logs/                    Runtime logs -- NOT committed
orchestrator/            State machine, agent loops, handover producer, cost tracker, telemetry
  test/                  Jest test suite (17 files)
runs/                    Run snapshots and cost reports -- NOT committed
schemas/                 handover.schema.json (1.0), project.schema.json, signals.js
scripts/                 validate-handovers.js, validate-project-yaml.js, secret-scan.js
vault/                   Shared agent memory -- NOT committed
CONTEXT.md               Canonical domain vocabulary + avoid-lists (read before naming)
MIGRATION.md             Notes from Windows / OneDrive migration
```

---

## Architecture

### State Machine (12 States)

```
INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE
     -> QA_RUNNING -> QA_COMPLETE -> UAT_RUNNING -> UAT_PACKAGED -> OWNER_UAT
     -> PHASE_COMPLETE   (terminal)
     -> ABORTED          (terminal)
```

Source: `orchestrator/states.js` (STATES enum + TRANSITIONS map).
Running states: INPUT_RUNNING, BUILD_RUNNING, QA_RUNNING, UAT_RUNNING.

### Agent Loops

| File | Agent | Provider | Role |
|------|-------|----------|------|
| `orchestrator/input-ai-loop.js` | Input AI | Gemini | Requirements gathering; readline prompts; compresses every 10 turns |
| `orchestrator/build-ai-loop.js` | Build AI | Claude | Implementation; emits Build Completion Signal or Blocking Signal |
| `orchestrator/qa-ai-loop.js` | QA AI | OpenAI | Independent skeptical review; reads Staging List delta since Checkpoint |
| `orchestrator/uat-create-loop.js` | UAT Create | deterministic | Packages test scripts; no LLM inference |

### Handover Envelope Protocol (ADR-003)

- YAML frontmatter + Markdown body.
- `source_files` list holds SHA256-pinned Artifact references.
- Routing metadata: `from_agent`, `to_agent`, `status`.
- JSON signals embedded in agent text trigger state transitions.
- Schema: `schemas/handover.schema.json`.

### Vault Memory (Two-Level)

```
/vault/memory/           Global cross-project memory
/vault/docs/             Global docs
/vault/{project-slug}/   Per-project memory (input, build, qa, uat sub-zones)
```

Vault ACL is enforced by `hooks/vault-acl.js` using minimatch patterns loaded from
`vault/.vault-acl.json` (schema 1.1). Violations logged to `logs/acl-violations.log`.

### Staging List and QA Checkpoints

- Staging List: `/vault/{project-slug}/memory/qa/pending-review.md`
- Sorter appends entries at each agent boundary.
- QA AI reads only the delta since its last Checkpoint marker -- never the full history.
- Checkpoint: `[CHECKPOINT] run=... at=...` line written by QA AI after each invocation.
- Run Snapshot (distinct from Checkpoint): `runs/{run_id}/snapshot.json` -- orchestrator crash recovery.

### Cost Tracking

Per-provider rates (token per million):

| Provider | Input | Output |
|----------|-------|--------|
| Claude | $0.003 | $0.015 |
| Gemini | $0.075 | $0.30 |
| OpenAI | $0.005 | $0.015 |
| stub | $10 | $0 |
| local | $0 | $0 |

Cost cap enforcement in `orchestrator/cost-tracker.js`; breach advances state to ABORTED.

### Lazy Scaffolding

Build AI creates files, folders, schemas, and DB structures only when needed during
implementation (ADR-010). No upfront skeleton or stubs at plan time.

---

## Development Workflow

### Run Tests

```bash
npm test                        # Jest suite (17 files in orchestrator/test/)
```

### Validate Schemas

```bash
npm run validate:handover       # Validates PHASE-*.md handover envelopes
npm run validate:acl            # Validates ACL hook config
node scripts/validate-handovers.js
node scripts/validate-project-yaml.js
node scripts/secret-scan.js
```

### CLI Commands

```bash
node cli/index.js start         # Start a new run
node cli/index.js status        # Show current run state
node cli/index.js resume        # Resume from Run Snapshot
node cli/index.js uat-pass      # Send PASS Signal (Owner action)
node cli/index.js uat-fail      # Send FAIL Signal with failure fields
node cli/index.js raise-cap     # Raise cost cap for current run
```

### Add a New Agent Loop

1. Add loop file to `orchestrator/`.
2. Add provider adapter to `adapters/` (or reuse existing).
3. Register new states + transitions in `orchestrator/states.js`.
4. Wire dispatch in `orchestrator/index.js`.
5. Add pricing entry to `config/pricing.js` if new provider.
6. Write tests in `orchestrator/test/`.

---

## Key Conventions

### Encoding (HARD RULE)

The global `~/.claude/settings.json` python guard **blocks writes** (`exit 2`) containing:
- Em-dash (`--` is the ASCII substitute)
- En-dash (`-` is the ASCII substitute)
- Smart / curly quotes (use straight `'` and `"`)

Write ASCII only. If a clean-ASCII edit still fails, the guard itself may have a syntax error --
inspect the python one-liner in `~/.claude/settings.json` rather than retrying the same write.

### Domain Terminology

`CONTEXT.md` is the canonical source. Avoid-lists there are enforced. Key pairs:

| Use | Do NOT use |
|-----|-----------|
| Input AI | requirements agent, input agent, collector |
| Build AI | developer AI, coder, engineer agent |
| QA AI | reviewer, checker, test agent, validator |
| UAT Create | UAT agent, test runner, user tester |
| Sorter | router, dispatcher, classifier, memory manager |
| Vault | database, memory store, knowledge base |
| Staging List | QA queue, review queue, pending list |
| Checkpoint | cursor, offset, last-read marker |
| Handover | message, payload, package, delivery |
| Artifact | attachment, document, file, output |
| Phase | sprint, milestone, iteration, stage |
| Lazy Scaffolding | demand-driven generation, just-in-time scaffolding |

### No Branches on main / master

Standing rule: if on `main` or `master`, create a feature branch first.
To enforce this with a hook, wire `.claude/skills/git-guardrails-claude-code/scripts/block-dangerous-git.sh`
as a `PreToolUse` `Bash` hook in `.claude/settings.json`.

### Comments

Write no comments unless the WHY is non-obvious. Do not document WHAT the code does.

---

## Active Hooks

Two layers apply: this project's `.claude/settings.json` and global `~/.claude/settings.json`.
The only hook that BLOCKS a write is the global PreToolUse encoding guard.

### Project hooks (`.claude/settings.json`)

| Event | Matcher | Hook | Effect | Blocks? |
|-------|---------|------|--------|---------|
| SessionStart | startup | `caveman-activate.js` | Turns on caveman compression mode | No |
| SessionStart | startup | `captain-caveman.js` | Captain Caveman persona / state init | No |
| SessionStart | startup | `wiki-memory-inject.js` | Injects the wiki index (8KB cap) | No |
| SessionStart | startup | `skill-metadata-loader.js` | Loads the skills registry | No |
| UserPromptSubmit | (all) | `caveman-mode-tracker.js` | Re-injects the caveman-mode reminder | No |
| PostToolUse | `Write\|Edit` | `check-encoding.js` | Flags em-dash / smart quotes / non-ASCII AFTER the write | No (post-write, advisory) |

### Global hooks (`~/.claude/settings.json`, apply to every project)

| Event | Matcher | Hook | Effect | Blocks? |
|-------|---------|------|--------|---------|
| PreToolUse | `Write\|Edit` | `pre-write-style.ps1` | Injects the "Pre-Write Style Rules" seen before each edit | No (advisory) |
| PreToolUse | `Write\|Edit` | inline python guard | `exit 2` if `content` / `new_string` contains em-dash, en-dash, or smart quotes | YES -- rejects the write before it lands |

Encoding workaround (the real blocker): write ASCII only -- `--` for em-dash, `-` for en-dash,
straight `'` `"`. The global python guard denies the write up front, so the edit never applies
until the content is clean. If a clean-ASCII edit still fails, the hook itself is buggy (a past
syntax error blocked valid ADR edits); inspect the python one-liner in `~/.claude/settings.json`
and `~/.claude/hooks/pre-write-style.ps1` instead of looping retries.

---

## Skill Audit Pipeline

Local-first, manual-run pipeline in `.audit/` that audits skills in rate-limit-safe chunks.
No unattended API spend; no auto-applied fixes. Full docs: `.audit/README.md`.

| Command | Effect |
|---------|--------|
| `node .audit/run.js --dry-run --limit 5` | Preview the selected chunk + the `/audit` prompt. No spend, no ledger write |
| `node .audit/run.js --limit 10` | Live run: calls `claude -p`, then records audited skills in `.audit/state.json` |
| `node .audit/run.js --skills adr,phase` | Audit an explicit set |
| `node .audit/determinism-check.js` | Run the skill determinism scripts; non-zero exit on any failure |
| `bash .audit/install-hook.sh` | Install the pre-push gate into `.git/hooks/` |

- Chunking: `run.js` picks the least-recently-audited skills (default 10, `chunkSize` in `state.json`) so a run never spans all 54 at once.
- Gate: `.audit/hooks/pre-push` runs the determinism check and aborts your push if a script fails (override `git push --no-verify`). The original spec's "PreToolUse hook that blocks merges" is not possible -- PreToolUse gates Claude tool calls, not git merges; the pre-push hook (local) plus the optional CI check (remote) are the real gates.
- CI: `.github/workflows/skill-audit.yml.disabled` is an inert nightly scaffold (propose-only). It never runs until renamed to `.yml` and given `ANTHROPIC_API_KEY`; see its header.

---

## Branch Protection

No hook enforces branch protection -- not in this repo's config, not in global, and the
`git-guardrails` script is not wired in. Protection of `main` / `master` is convention only
(global rule: branch first).

- Standing rule: before any commit, if on `main` or `master`, create a feature branch first.
- To actually enforce, wire `.claude/skills/git-guardrails-claude-code/scripts/block-dangerous-git.sh` as a `PreToolUse` `Bash` hook.

---

## CI / GitHub Actions

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `validate-handover.yml` | PR touching `vault/**/PHASE-*.md` or schema files | Validates handover envelopes against `schemas/handover.schema.json` |
| `validate-project-yaml.yml` | PR touching `vault/**/project.yaml` | Validates project.yaml against `schemas/project.schema.json` |
| `skill-audit.yml.disabled` | (inert) | Nightly scaffold; rename to `.yml` + add `ANTHROPIC_API_KEY` to enable |

---

## Config Hygiene

- Repo-root `settings.json` / `settings.local.json` are stray: their hook paths and permissions
  reference a different project (`C:\Users\GreenSide\Documents\Claude-ITect-Skill Update`), not
  this repo. Claude Code loads `.claude/settings.json` + `.claude/settings.local.json`, so
  these root copies are inactive cruft -- safe to delete.
- `.claude/settings.json` itself still contains stale Windows absolute paths from the OneDrive
  migration (see `MIGRATION.md`). Hooks that depend on those paths will silently no-op on Linux
  until the paths are corrected to relative or Linux-absolute forms.
- Global `~/.claude/settings.json` `statusLine` also points at that foreign `Claude-ITect-Skill
  Update` path; broken on this layout. Repoint or remove.

---

## Test Suite Reference

Jest 29.7.0. All tests in `orchestrator/test/`.

| File | Covers |
|------|--------|
| `states.test.js` | State machine transitions |
| `input-ai-loop.test.js` | Input AI agent loop |
| `build-ai-loop.test.js` | Build AI agent loop |
| `qa-ai-loop.test.js` | QA AI agent loop |
| `uat-create-loop.test.js` | UAT Create loop |
| `handover-producer.test.js` | Handover generation and validation |
| `staging-list.test.js` | Checkpoint and delta logic |
| `snapshot.test.js` | Run snapshot persistence |
| `cost-tracker.test.js` | Cost aggregation and cap enforcement |
| `telemetry.test.js` | Event emission |
| `build-report.test.js` | Build Completion Report generation |
| `qa-report.test.js` | QA Report generation |
| `sorter.test.js` | Memory routing |
| `credentials.test.js` | Auth credential management |
| `claude-code-wire-proof.test.js` | Anthropic SDK integration |
| `gemini-wire-proof.test.js` | Google Generative AI integration |
| `integration.test.js` | End-to-end flow |

---

## Key Source Files Quick Reference

| File | Purpose |
|------|---------|
| `orchestrator/index.js` | executeRun() -- main state machine loop, adapter dispatch, cost cap |
| `orchestrator/states.js` | STATES enum, TRANSITIONS map, terminal state detection |
| `orchestrator/handover-producer.js` | Reads/validates Handover, SHA-pins artifacts, serializes YAML |
| `orchestrator/staging-list.js` | appendEntry(), readDelta(), checkpoint management |
| `orchestrator/snapshot.js` | writeSnapshot() / readSnapshot() for crash recovery |
| `orchestrator/cost-tracker.js` | Per-lane cost aggregation, cap enforcement |
| `orchestrator/telemetry.js` | JSONL event log + notifications (cost_breach, acl_halt, adapter_error) |
| `orchestrator/signal-extractor.js` | Scans agent text for embedded JSON signals |
| `adapters/base-adapter.js` | runWithRetry() with exponential backoff and stall detection |
| `adapters/chat-factory.js` | createRetryChatInterface() -- history management, compression callback |
| `adapters/claude-code.js` | Anthropic SDK chat; Build AI system prompt |
| `adapters/gemini.js` | Google Generative AI chat; Input AI system prompt |
| `adapters/qa-ai.js` | OpenAI chat; QA AI system prompt (skeptical review) |
| `adapters/stub.js` | Deterministic mock for tests |
| `hooks/vault-acl.js` | checkWritePermitted(), recordWrite(), recordViolation() |
| `schemas/signals.js` | Action enums for agent coordination |
| `config/pricing.js` | Token rates per provider |
| `cli/index.js` | CLI entry point; parseArgs(), loadRunState(), writeRunState() |

<!-- stripe-projects-cli managed:claude-md:start -->
look at AGENTS.md for your rules
<!-- stripe-projects-cli managed:claude-md:end -->


[[SETUP]]

## Character Constraints
Never use non-ASCII characters (emojis, em-dashes, Unicode triangles/symbols) in source files or docs. A pre-commit hook blocks these. Use plain ASCII equivalents (e.g., '-' not em-dash, '->' not arrow).

## Testing & Build Discipline
After code changes, always run the build AND the test suite, and verify the actual output (do not treat exit 0 as a pass when a Docker/emulator/connection error may have occurred). Confirm tests are green before committing.

## Git & Push Workflow
Before attempting a push, verify a git remote is configured and the auth token is valid. Follow the safe-push checklist. Do not attempt to prune protected/ruleset-guarded branches; flag them for manual UI deletion instead.

## PowerShell Commands
Always emit complete PowerShell commands (include cmdlet name and required params like -Method). Resolve vault/file paths absolutely from the project root, never relative to CWD.

## Auto-mode Restrictions
Edits to settings.json and recursive deletes are hard-blocked by the auto-mode classifier; surface these to the user to run manually instead of retrying.