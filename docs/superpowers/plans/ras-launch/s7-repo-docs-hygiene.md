# S7 Repo and Docs Hygiene Implementation Plan

> For agentic workers: execute task by task, commit after each task. Steps use checkbox syntax.

**Goal:** Make CLAUDE.md accurate and complete for the launch architecture (hosted layer + Electron app), remove circular placeholders, and clean the repo root of stray artifacts, with a jest guard so it stays clean.

**Architecture:** Docs/file-moves only. No production source edited. One new jest test (`tests/repo-hygiene.test.js`) pins the invariants. Branch: `feat/ouroboros-console` (not main).

**Tech stack:** Node, Jest 29, git.

## Seam contracts

Inputs needed from other plans: none (wave 0). CLAUDE.md describes the target state per ADR 0002 (orchestrator/server.js canonical; server/index.js deleted by another plan). To stay true before and after that deletion, CLAUDE.md names `server/` only as "legacy; being removed, see ADR 0002" and the hygiene test does NOT assert server/index.js existence.

Outputs provided to other plans:
- A CLAUDE.md that other plans can append a "Deployment" paragraph to (section `## Hosted Layer` ends with a marker line `<!-- deploy-notes -->`).
- Repo root free of stray files; `docs/archive/root-strays/` and `docs/archive/design-import/` hold moved material.
- `tests/repo-hygiene.test.js` as a guard.

## Files touched (exact)

- Modify: `E:\repos\AALS\CLAUDE.md` (full rewrite)
- Modify: `E:\repos\AALS\AGENTS.md` (remove `[[CLAUDE]]`)
- Create: `E:\repos\AALS\tests\repo-hygiene.test.js`
- git mv: `ChatGPT Image Jun 5, 2026, 11_14_30 PM.png`, `AAL Dashboard.canvas`, `Project Map.canvas` -> `docs/archive/root-strays/`
- git mv: `HTML import/` -> `docs/archive/html-import/`; `.design-import/` -> `docs/archive/design-import/`
- git rm: `Case - TEst Case.md`, `Source - TEst Source.md`, `Suspect - Test Suspect.md` (empty template test notes)
- Root `settings.json` / `settings.local.json`: verified absent at plan time; test asserts they stay absent.
- NOT touched (surface to user): `~/.claude/settings.json` statusLine pointing at foreign `Claude-ITect-Skill Update` path; auto-mode hard-blocks edits. Tell the user to repoint or remove it manually.

---

## Task 1: Failing hygiene test

- [ ] Create `E:\repos\AALS\tests\repo-hygiene.test.js`:

```js
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

describe('repo hygiene', () => {
  const claude = read('CLAUDE.md');
  const pkg = JSON.parse(read('package.json'));

  test('no circular placeholders or stale AGENTS pointer', () => {
    expect(claude).not.toMatch(/\[\[(SETUP|CLAUDE)\]\]/);
    expect(read('AGENTS.md')).not.toMatch(/\[\[(SETUP|CLAUDE)\]\]/);
    expect(claude).not.toMatch(/look at AGENTS\.md/i);
  });

  test('CLAUDE.md is ASCII only', () => {
    expect(/[^\x00-\x7F]/.test(claude)).toBe(false);
  });

  test('every npm script named in CLAUDE.md exists', () => {
    const named = ['server', 'app', 'app:dev', 'build:web', 'mint:jwt', 'check:pins', 'test:wire'];
    for (const s of named) {
      expect(pkg.scripts[s]).toBeDefined();
      expect(claude).toContain('npm run ' + s);
    }
  });

  test('every top-level dir in CLAUDE.md layout exists', () => {
    const dirs = ['app', 'web', 'ds-kit', 'server', 'infra', 'tests', 'skills', 'the-question',
      'adapters', 'cli', 'config', 'docs', 'hooks', 'orchestrator', 'schemas', 'scripts'];
    for (const d of dirs) {
      expect(exists(d)).toBe(true);
      expect(claude).toMatch(new RegExp('^' + d + '/', 'm'));
    }
  });

  test('hosted layer section names real modules', () => {
    for (const f of ['api-router', 'tenant-scope', 'wallet', 'cap-guard', 'stripe-webhook-endpoint', 'server']) {
      expect(exists('orchestrator/' + f + '.js')).toBe(true);
      expect(claude).toContain(f + '.js');
    }
  });

  test('skill count in CLAUDE.md matches .claude/skills', () => {
    const n = fs.readdirSync(path.join(ROOT, '.claude/skills')).length;
    expect(claude).toContain(n + ' skills');
  });

  test('root has no strays', () => {
    const strays = ['settings.json', 'settings.local.json', 'Case - TEst Case.md',
      'Source - TEst Source.md', 'Suspect - Test Suspect.md', 'HTML import', '.design-import',
      'AAL Dashboard.canvas', 'Project Map.canvas'];
    for (const s of strays) expect(exists(s)).toBe(false);
    const rootFiles = fs.readdirSync(ROOT);
    expect(rootFiles.filter((f) => /\.png$/i.test(f))).toEqual([]);
  });

  test('archived material present', () => {
    expect(exists('docs/archive/root-strays')).toBe(true);
    expect(exists('docs/archive/html-import')).toBe(true);
    expect(exists('docs/archive/design-import')).toBe(true);
  });
});
```

- [ ] Run `npx jest tests/repo-hygiene.test.js --no-coverage`. Expected: FAIL on placeholders, scripts, strays, archive.
- [ ] Commit: `git add tests/repo-hygiene.test.js && git commit -m "test(hygiene): failing repo hygiene guard"` (append Co-Authored-By line from session attribution).

## Task 2: Move and delete root strays

- [ ] Confirm nothing executable references them (docs mentions are historical and acceptable):

```bash
cd /e/repos/AALS && grep -rIl --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=docs -e "HTML import" -e "design-import" -e "Project Map.canvas" -e "AAL Dashboard.canvas" -e "ChatGPT Image" . ; echo "exit=$?"
```
Expected: only `.gitignore`/`.cursorignore`/`.dockerignore` style entries or no output. If any code file (js, json, yml) outside docs/ appears, STOP and fix that reference in this task (update the path to docs/archive/...). Known doc-only mentions (docs/Agentic-Assembly-Line System GitHub.md, docs/architecture-recovery/architecture-recovery.md, docs/superpowers/plans/2026-06-17-organic-loaders.md, Excalidraw/*.md, Case file) are left as historical.

- [ ] Move and delete:

```bash
cd /e/repos/AALS
mkdir -p docs/archive/root-strays
git mv "ChatGPT Image Jun 5, 2026, 11_14_30 PM.png" docs/archive/root-strays/
git mv "AAL Dashboard.canvas" docs/archive/root-strays/
git mv "Project Map.canvas" docs/archive/root-strays/
git mv "HTML import" docs/archive/html-import
git mv .design-import docs/archive/design-import
git rm -q "Case - TEst Case.md" "Source - TEst Source.md" "Suspect - Test Suspect.md"
ls settings.json settings.local.json 2>&1 | head -2
```
Expected: last command reports both missing (nothing to delete). If `git mv .design-import` fails because untracked files exist, run `mv .design-import docs/archive/design-import` and `git add docs/archive/design-import`.

- [ ] Check `.design-sync` config does not point at `.design-import`: `grep -rn "design-import" .design-sync .gitignore .dockerignore .cursorignore`. Update any hit to `docs/archive/design-import`. Expected after: no hit for the old path.
- [ ] Commit: `chore(repo): archive root strays, delete empty test notes`.

## Task 3: Rewrite CLAUDE.md

- [ ] First, verify facts to be written (adjust the content below only if a command disagrees):

```bash
cd /e/repos/AALS
ls .claude/skills | wc -l            # expect 67
git ls-files orchestrator/test | wc -l   # expect 49
git ls-files tests | wc -l            # expect 8
ls server                             # alerts.js auth.js index.js list-runs.js render.yaml (+ tests)
```
If the skill count differs from 67, use the real number in the file (test asserts `<n> skills`).

- [ ] Overwrite `E:\repos\AALS\CLAUDE.md` with exactly this content (ASCII only; keep the three-agent, state machine, handover, vault, cost, scaffolding material, drop Config Hygiene, duplicated Active Hooks tables, Branch Protection section and the `[[SETUP]]` line and the "look at AGENTS.md" line):

````markdown
# Agentic Assembly Line (Ourobores) -- Project Instructions

Project-specific guidance for Claude Code. Global rules live in `~/.claude/CLAUDE.md`.
Domain terms and avoid-lists are in `CONTEXT.md` (read before naming anything; avoid-lists are enforced).
Launch scope and decisions: `docs/superpowers/adrs/0002-launch-readiness-scope.md`.
Stripe Projects CLI notes live in `AGENTS.md`.

## What This Repo Is

A three-agent software delivery pipeline plus a hosted commercial layer. Specialist agents run on
separate LLM providers and exchange work through filesystem-mediated Handover envelopes. A thin
Node.js Orchestrator (state machine) coordinates invocations; it does not perform inference.

```
Input AI (Gemini) -> Build AI (Claude) -> QA AI (OpenAI) -> UAT Create (deterministic)
```

Two delivery surfaces ship on greensidegaming.org: the hosted service (Docker image, `render.yaml`,
behind the Cloudflare proxy) and the signed Electron app. `orchestrator/server.js` is the single
canonical backend. `server/` is legacy and is being removed (ADR 0002).

## Repository Layout

```
.audit/            Skill audit pipeline (manual-run, rate-limit-safe)
.claude/           Claude Code config, hooks, and 67 skills (.claude/skills/)
.github/workflows/ CI: handover validation, project YAML validation, disabled skill audit
adapters/          Provider chat adapters (Claude, Gemini, OpenAI, stub, UAT)
app/               Electron desktop app (main.js, preload.js, src/, electron-builder.json)
cli/               CLI entry point (start, status, resume, uat-pass, uat-fail, raise-cap)
config/            Pricing rates per provider, signal enums
docs/              Architecture specs, ADRs, plans (docs/superpowers/), archive (docs/archive/)
ds-kit/            Design system kit shared by app and web
hooks/             Vault ACL enforcement (vault-acl.js)
infra/             Compose files, LiteLLM config, key rotation and secret scripts
logs/              Runtime logs -- NOT committed
orchestrator/      State machine, agent loops, hosted layer, cost tracker, telemetry (+ test/)
runs/              Run snapshots and cost reports -- NOT committed
schemas/           handover.schema.json, project.schema.json, signals.js
scripts/           validate-handovers.js, validate-project-yaml.js, secret-scan.js, check-pins.js, mint-dev-jwt.js
server/            Legacy Express-style server (superseded by orchestrator/server.js; see ADR 0002)
skills/            Repo-shipped skill sources injected into pipeline agent prompts
tests/             Root-level Jest tests (telemetry, pricing, signal-extractor, run-recovery, ...)
the-question/      Product framing and prompt material for the Input AI
vault/             Shared agent memory -- NOT committed
web/               Static hosted web client (index, signup, dashboard, callback), built by build:web
```

## Architecture

### State Machine (12 States)

```
INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE
     -> QA_RUNNING -> QA_COMPLETE -> UAT_RUNNING -> UAT_PACKAGED -> OWNER_UAT
     -> PHASE_COMPLETE   (terminal)
     -> ABORTED          (terminal)
```

Source: `orchestrator/states.js` (STATES enum + TRANSITIONS map).

### Agent Loops

| File | Agent | Provider | Role |
|------|-------|----------|------|
| `orchestrator/input-ai-loop.js` | Input AI | Gemini | Requirements gathering; compresses every 10 turns |
| `orchestrator/build-ai-loop.js` | Build AI | Claude | Implementation; Build Completion Signal or Blocking Signal |
| `orchestrator/qa-ai-loop.js` | QA AI | OpenAI | Skeptical review of the Staging List delta since Checkpoint |
| `orchestrator/uat-create-loop.js` | UAT Create | deterministic | Packages test scripts; no LLM inference |

### Hosted Layer

Request path for a hosted run:

```
HTTP -> orchestrator/server.js (dispatch, health, static web)
     -> orchestrator/api-router.js (JSON routes: /wallet, /runs, /runs/:id, /wallet/topup)
     -> orchestrator/auth.js + jwt-verify.js (token -> tenantContext; never from request params)
     -> orchestrator/tenant-scope.js (every read/write scoped to the tenant)
     -> orchestrator/wallet.js + cap-guard.js (balance check, per-run cap, daily-ceiling.js)
     -> orchestrator/services.js (startRun / resumeRun / getRun / listRuns / createTopUp)
     -> orchestrator/index.js executeRun()
```

Stripe webhook entry: `POST /stripe/webhook` is handled in `orchestrator/server.js` dispatch (raw body,
signature verified) by `orchestrator/stripe-webhook-endpoint.js`, which calls `stripe-webhook.js` to
credit the tenant ledger (`ledger.js`, `tenant-ledger.js`, `tenant-store.js`). Ledger and tenant state
move to Postgres on Neon for production (ADR 0002). Alerts: `server/alerts.js` until ported.
<!-- deploy-notes -->

### Handover Envelope Protocol (ADR-003)

YAML frontmatter + Markdown body; `source_files` holds SHA256-pinned Artifact references; routing
metadata `from_agent`, `to_agent`, `status`; JSON signals embedded in agent text trigger transitions.
Schema: `schemas/handover.schema.json`.

### Vault Memory (Two-Level)

```
/vault/memory/           Global cross-project memory
/vault/docs/             Global docs
/vault/{project-slug}/   Per-project memory (input, build, qa, uat sub-zones)
```

ACL enforced by `hooks/vault-acl.js` from `vault/.vault-acl.json` (schema 1.1). Violations go to
`logs/acl-violations.log`.

### Staging List and QA Checkpoints

Staging List: `/vault/{project-slug}/memory/qa/pending-review.md`. QA AI reads only the delta since its
last `[CHECKPOINT] run=... at=...` marker. Run Snapshot (`runs/{run_id}/snapshot.json`) is distinct and
used for orchestrator crash recovery.

### Cost Tracking

Rates are USD per million tokens (see `config/pricing.js`, the source of truth; verify before quoting).

| Provider | Input | Output |
|----------|-------|--------|
| Claude | 3 | 15 |
| Gemini | 0.075 | 0.30 |
| OpenAI | 5 | 15 |
| stub | 10 | 0 |
| local | 0 | 0 |

Cap enforcement in `orchestrator/cost-tracker.js`; breach advances state to ABORTED.

### Lazy Scaffolding

Build AI creates files, folders, schemas, and DB structures only when needed (ADR-010).

## Development Workflow

Platform is Windows 11 with PowerShell 7+ (Git Bash also available). Hook and path wording elsewhere in
older docs that says Linux is stale.

```bash
npm test                         # full Jest suite: orchestrator/test/ (49 files), tests/ (8 files), server/*.test.js
npm run test:wire                # wire-proof tests only (hit real provider SDKs; need keys)
npx jest orchestrator/test/wallet.test.js            # one test file
npx jest orchestrator/test/wallet.test.js -t "name"  # one test by name
npm run check:pins               # verify pinned dependency versions (scripts/check-pins.js)
npm run validate:handover        # handover envelope validation
npm run validate:acl             # vault ACL hook validation
npm run server                   # start orchestrator/server.js (hosted backend)
npm run mint:jwt                 # mint a dev JWT for local API calls
npm run build:web                # vite build of web/ (vite.web.config.js)
npm run app                      # launch the Electron app
npm run app:dev                  # Electron app in dev mode
node cli/index.js start|status|resume|uat-pass|uat-fail|raise-cap
node scripts/validate-project-yaml.js
node scripts/secret-scan.js
```

### Add a New Agent Loop

1. Add loop file to `orchestrator/`. 2. Add or reuse an adapter in `adapters/`. 3. Register states and
transitions in `orchestrator/states.js`. 4. Wire dispatch in `orchestrator/index.js`. 5. Add pricing in
`config/pricing.js` if new provider. 6. Write tests in `orchestrator/test/`.

## Key Conventions

### Encoding (HARD RULE)

ASCII only in code, docs, and config. The global `~/.claude/settings.json` guard blocks writes
containing em-dash, en-dash, or smart quotes (use `--`, `-`, straight quotes). If a clean-ASCII edit
still fails, inspect the guard in `~/.claude/settings.json` instead of retrying.

### Domain Terminology

Use / Do NOT use: Input AI (not requirements agent) | Build AI (not coder) | QA AI (not reviewer) |
UAT Create (not test runner) | Sorter (not router) | Vault (not database) | Staging List (not review
queue) | Checkpoint (not cursor) | Handover (not message/payload) | Artifact (not attachment) |
Phase (not sprint) | Lazy Scaffolding. Full list in `CONTEXT.md`.

### Branches

Never commit on `main` or `master`; create a feature branch first. Enforcement is convention only
(optional hook: `.claude/skills/git-guardrails-claude-code/scripts/block-dangerous-git.sh` as a
PreToolUse Bash hook).

### Comments

Write no comments unless the WHY is non-obvious.

## Hooks

Project hooks in `.claude/settings.json` (SessionStart caveman/wiki/skill loaders, UserPromptSubmit
caveman tracker, PostToolUse `check-encoding.js` advisory). The only blocking hook is the global
PreToolUse encoding guard in `~/.claude/settings.json`. Edits to settings.json are hard-blocked by the
auto-mode classifier; ask the user to make them.

## Skill Audit Pipeline

Manual-run, in `.audit/` (docs: `.audit/README.md`): `node .audit/run.js --dry-run --limit 5` previews,
`node .audit/run.js --limit 10` runs live, `node .audit/determinism-check.js` checks scripts,
`bash .audit/install-hook.sh` installs the pre-push gate. CI scaffold
`.github/workflows/skill-audit.yml.disabled` is inert until renamed and given `ANTHROPIC_API_KEY`.

## CI

`validate-handover.yml` (PRs touching `vault/**/PHASE-*.md` or schemas) and
`validate-project-yaml.yml` (PRs touching `vault/**/project.yaml`).

## Key Source Files

`orchestrator/index.js` executeRun | `states.js` | `handover-producer.js` | `staging-list.js` |
`snapshot.js` | `cost-tracker.js` | `telemetry.js` | `signal-extractor.js` | `adapters/base-adapter.js`
runWithRetry | `adapters/chat-factory.js` | `hooks/vault-acl.js` | `schemas/signals.js` |
`config/pricing.js` | `cli/index.js`.
````

- [ ] Correct any file named in the block that does not exist (`ls orchestrator/staging-list.js` -- it may be `qa-staging-cursor.js`; replace with the real name and drop `the-question/` description if its contents differ: `ls the-question`). Fix `skills/` and `the-question/` descriptions to match `ls` output.
- [ ] Verify pricing table against `config/pricing.js` (`cat config/pricing.js`); the CLAUDE.md numbers must match the file's per-million values. Fix the table, never the code.

## Task 4: AGENTS.md

- [ ] Edit `E:\repos\AALS\AGENTS.md`: delete the trailing `[[CLAUDE]]` line (keep the stripe-projects-cli managed block untouched). Add one line before it: `See CLAUDE.md for project instructions.`

## Task 5: Verify and commit

- [ ] `npx jest tests/repo-hygiene.test.js --no-coverage` Expected: all 8 tests PASS.
- [ ] `npm test` Expected: full suite green (compare against baseline; this plan edits no source, so any red test is pre-existing - note it, do not fix here). Confirm real output, not just exit code.
- [ ] `node scripts/secret-scan.js` Expected: clean.
- [ ] `git status --short` Expected: only the files listed in "Files touched" plus `.claude/settings.json` and ADR 0002 (pre-existing, not part of this plan; do not stage them).
- [ ] Commit: `git add CLAUDE.md AGENTS.md docs/archive tests/repo-hygiene.test.js && git commit -m "docs: rewrite CLAUDE.md for hosted layer, clean repo root"` with the Co-Authored-By line.
- [ ] Final message to the user must state: global `~/.claude/settings.json` statusLine still points at the foreign `Claude-ITect-Skill Update` path and must be repointed or removed manually.

## Done criteria

Hygiene test green; CLAUDE.md has Hosted Layer section, all listed dirs and scripts, single-test example; no placeholders; repo root has no PNG/canvas/test-note strays; archive dirs populated.
