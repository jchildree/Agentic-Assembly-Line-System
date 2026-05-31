# AAL Handoff-Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce the committed artifact package that lets a senior developer plus a coding agent build AAL to shippable v1.0 without re-deriving contracts or consulting the author.

**Architecture:** Promote ADR prose contracts to machine-consumable files (schemas, ACL map, adapter-interface doc), reconcile the stale Plan v1.1 against the now-ratified ADRs, scaffold the orchestrator repo + setup, wire CI validation, and cap it with a HANDOFF.md entrypoint. No agent/orchestrator business logic is written here -- that is the build the coworker performs.

**Tech Stack:** Node.js (orchestrator), ajv (JSON Schema draft-07), minimatch (ACL globs), GitHub Actions (CI), Markdown + YAML (vault docs).

**Source of truth:** spec at `docs/superpowers/specs/2026-05-30-handoff-readiness-design.md`. Precedence on conflict (spec section 4): most-recent ACCEPTED ADR > ratified REQ > Plan v1.1 > wiki/Excalidraw/memory.

**Status note:** Bundle B (requirement ratification) is COMPLETE as of 2026-05-31 -- all 14 ADRs + 11 REQs ACCEPTED. This plan covers Bundles E, A, C, D, F. Sequence: E (reconcile) and A (contracts) first; C and D next (D after C); F last.

---

## File Structure

Files created or modified by this plan:

- `docs/Project_Proposal_Plan_AAL_v1.1.md` -- MODIFY: correct stale vault layout + ADR path (Bundle E).
- `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md` -- MODIFY: transcribe R-01..R-11, classify all rows (Bundle E).
- `schemas/handover.schema.json` -- CREATE: full JSON Schema draft-07 for the ADR-003 envelope (Bundle A).
- `schemas/test/handover.schema.test.js` -- CREATE: ajv validation tests (valid + malformed) (Bundle A).
- `schemas/fixtures/handover-valid.md` -- CREATE: the ADR-003 example envelope as a fixture (Bundle A).
- `schemas/fixtures/handover-invalid.md` -- CREATE: a malformed envelope fixture (Bundle A).
- `vault/.vault-acl.json` -- CREATE: the ADR-002 permission map (Bundle A).
- `hooks/vault-acl.js` -- CREATE: the ACL hook from ADR-002 (Bundle A).
- `hooks/test/vault-acl.test.js` -- CREATE: legal-write-passes / illegal-write-denied tests (Bundle A).
- `docs/contracts/adapter-interface.md` -- CREATE: consolidated normative adapter contract (Bundle A).
- `package.json` -- CREATE: orchestrator app manifest, pinned deps (Bundle C).
- `SETUP.md` -- CREATE: install + credential + run-one-sample doc (Bundle C).
- Repo skeleton dirs: `orchestrator/`, `adapters/`, `schemas/`, `hooks/`, `runs/`, `logs/` with `.gitkeep` (Bundle C).
- `.github/workflows/validate-handover.yml`, `validate-vault-acl.yml`, `validate-phase-registry.yml`, `validate-adr-impact-matrix.yml`, `validate-adr-status-transitions.yml` -- CREATE (Bundle D).
- `docs/test-strategy.md` -- CREATE: platform test strategy (Bundle D).
- `runs/_golden/` -- CREATE: golden end-to-end fixture run (Bundle D).
- `HANDOFF.md` -- CREATE: the entrypoint doc (Bundle F).

---

## Task 1: Reconcile Plan v1.1 vault layout (Bundle E)

**Files:**
- Modify: `docs/Project_Proposal_Plan_AAL_v1.1.md` (lines 85, 155-158, 244, 269-272, 348 carry stale layout; line 89, 187, 348 cite `/docs/adr/`)

- [ ] **Step 1: Read the conflicting sections**

Run: open `docs/Project_Proposal_Plan_AAL_v1.1.md`, locate every `/shared/`, `/qa-only/`, `/qa-reports/`, `/handover/` reference and every `/docs/adr/` reference.
Expected: the ASCII architecture box (lines ~155-158), the ACL table (lines ~269-272), and deliverable lines (85, 89, 187, 348).

- [ ] **Step 2: Replace the vault-layout references with the ADR-002 zone model**

The ratified layout (ADR-002) is:
```text
/vault/
  memory/{input,build,qa}/        <- global zones
  docs/  queries/  tools/         <- global
  {project-slug}/
    memory/{input,build,qa}/      <- per-project; qa private
    docs/  queries/  handover/    <- per-project; handover = ADR-003 envelopes only
```
Replace the four-zone `/shared/ /qa-only/ /qa-reports/ /handover/` model everywhere it appears with this. The ACL table must match the ADR-002 permission matrix (Input writes `{slug}/memory/input/**`, QA private `{slug}/memory/qa/**`, etc.).

- [ ] **Step 3: Replace `/docs/adr/INDEX.md` references with the vault-canonical index**

ADR-013 retired `/docs/adr/`. Replace every `/docs/adr/INDEX.md` (and `/docs/adr/` path) with `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md` (vault-canonical).

- [ ] **Step 4: Add a superseded-pointer note at each corrected site**

At the top of each corrected section add one line: `> Layout corrected 2026-05-31 to ADR-002 zones (was the pre-ratification four-zone model). ADR-002 wins per the authoritative-source rule.`

- [ ] **Step 5: Verify no stale tokens remain**

Run: `rg -n "qa-only|qa-reports|/shared/|/docs/adr/" "docs/Project_Proposal_Plan_AAL_v1.1.md"`
Expected: no matches (or only inside the superseded-pointer note quoting the old model).

- [ ] **Step 6: Commit**

```bash
git add "docs/Project_Proposal_Plan_AAL_v1.1.md"
git commit -m "docs: reconcile Plan v1.1 vault layout + ADR path to ratified ADR-002/013"
```

---

## Task 2: Complete the Risk Register (Bundle E)

**Files:**
- Modify: `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md`
- Read source: `docs/Project_Proposal_Plan_AAL_v1.1.md` (R-01..R-11 defined there)

- [ ] **Step 1: Extract R-01..R-11 from Plan v1.1**

Run: `rg -n "R-0[1-9]|R-1[01]" "docs/Project_Proposal_Plan_AAL_v1.1.md"`
Expected: the eleven earlier risk rows with their text + mitigations.

- [ ] **Step 2: Transcribe R-01..R-11 into the Risk Register table**

Add a section above the existing ADR-001 risks:
```markdown
## Earlier Risks (R-01 through R-11)

| ID | Risk | Mitigation | Likelihood | Impact |
|----|------|-----------|-----------|--------|
| R-01 | <text from Plan> | <mitigation> | <Low/Med/High> | <Low/Med/High> |
... (rows R-02 .. R-11)
```
Fill each row from the Plan text. Classify likelihood/impact for every row (no "deferred").

- [ ] **Step 3: Classify the R-12..R-15 rows too**

Add Likelihood + Impact columns to the existing ADR-001 risk table (R-12 cost overrun, R-13 rate-limit, R-14 API drift, R-15 credential leak). R-15 is Impact High per REQ-009.

- [ ] **Step 4: Replace the deferred-classification note**

Remove "Not yet formally classified ... deferred to Phase 03 kickoff." Replace with: `All rows classified 2026-05-31.`

- [ ] **Step 5: Verify completeness**

Run: `rg -n "Not yet transcribed|Not yet formally classified|deferred" "docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md"`
Expected: no matches.

- [ ] **Step 6: Commit**

```bash
git add "docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md"
git commit -m "docs: complete Risk Register -- transcribe R-01..R-11, classify all rows"
```

---

## Task 3: Handover JSON Schema + ajv tests (Bundle A)

**Files:**
- Create: `schemas/handover.schema.json`
- Create: `schemas/fixtures/handover-valid.md`, `schemas/fixtures/handover-invalid.md`
- Test: `schemas/test/handover.schema.test.js`
- Source of truth: ADR-003 (envelope fields + JSON Schema excerpt at lines 85-102)

- [ ] **Step 1: Write the failing test**

```javascript
const Ajv = require("ajv");
const addFormats = require("ajv-formats");
const fs = require("fs");
const path = require("path");
const matter = require("gray-matter");

const schema = JSON.parse(fs.readFileSync(path.join(__dirname, "../handover.schema.json"), "utf8"));
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

function envelope(fixture) {
  const raw = fs.readFileSync(path.join(__dirname, "../fixtures", fixture), "utf8");
  return matter(raw).data;
}

test("valid envelope passes", () => {
  expect(validate(envelope("handover-valid.md"))).toBe(true);
});

test("malformed envelope is rejected", () => {
  expect(validate(envelope("handover-invalid.md"))).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest schemas/test/handover.schema.test.js`
Expected: FAIL -- `handover.schema.json` not found.

- [ ] **Step 3: Write the schema**

Create `schemas/handover.schema.json` as full draft-07 covering every ADR-003 required field: `schema_version` (const "1.0"), `run_id`, `handover_id`, `phase_id`, `from_agent`, `from_provider`, `to_agent`, `to_provider`, `issued_at` (format date-time), `status` (enum READY/BLOCKED/RETURNED/SUPERSEDED), `replaces` (string|null), `languages_declared` (array of string), `source_files` (array of {path, sha256}), `acceptance_criteria` (array of {id, description}), `open_questions` (array), `blockers` (array), `confidence` (enum high/medium/low), `producer_run_log`, `producer_cost_estimate_usd` (number). Add optional `web_sources` (array of {url, tier int 1-4, confidence}) per ADR-007. `additionalProperties: false`.

- [ ] **Step 4: Write the fixtures**

`handover-valid.md`: the ADR-003 example envelope (lines 41-77) as YAML frontmatter + a body line.
`handover-invalid.md`: same but `status: "BLOCKED"` with empty `blockers: []` AND drop the required `confidence` field (two violations).

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest schemas/test/handover.schema.test.js`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add schemas/handover.schema.json schemas/fixtures schemas/test/handover.schema.test.js
git commit -m "feat: add handover JSON Schema (ADR-003) with ajv validation tests"
```

---

## Task 4: Vault ACL map + hook + tests (Bundle A)

**Files:**
- Create: `vault/.vault-acl.json` (copy the ADR-002 embedded map verbatim, lines 90-179)
- Create: `hooks/vault-acl.js` (the ADR-002 hook impl, lines 190-232)
- Test: `hooks/test/vault-acl.test.js`
- Source of truth: ADR-002

- [ ] **Step 1: Write the failing test**

```javascript
const path = require("path");
process.env.AAL_VAULT_ROOT = path.join(__dirname, "../../vault");
const { checkWritePermitted } = require("../vault-acl");

test("legal write passes", () => {
  const r = checkWritePermitted("input-ai", "demo/memory/input/note.md");
  expect(r.allowed).toBe(true);
});

test("illegal write denied", () => {
  const r = checkWritePermitted("input-ai", "demo/memory/qa/secret.md");
  expect(r.allowed).toBe(false);
});

test("unknown agent denied", () => {
  expect(checkWritePermitted("ghost", "demo/docs/x.md").allowed).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest hooks/test/vault-acl.test.js`
Expected: FAIL -- cannot find `../vault-acl` or ACL file.

- [ ] **Step 3: Create the ACL map**

Copy the ADR-002 `.vault-acl.json` block (lines 90-179) verbatim into `vault/.vault-acl.json`. Verify it is valid JSON, no BOM. The map already reflects the corrected QA `{slug}/docs/**` WRITE access.

- [ ] **Step 4: Create the hook**

Copy the ADR-002 `vault-acl.js` (lines 190-232) into `hooks/vault-acl.js`. It substitutes `{project-slug}` at runtime; in the test the path `demo/...` matches `{project-slug}/...` patterns via minimatch only after substitution -- so the hook must replace `{project-slug}` with the first path segment before matching. Add that substitution in `checkWritePermitted` before the `minimatch` loop.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest hooks/test/vault-acl.test.js`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add vault/.vault-acl.json hooks/vault-acl.js hooks/test/vault-acl.test.js
git commit -m "feat: add vault ACL map + hook (ADR-002) with permission tests"
```

---

## Task 5: Adapter Interface contract (Bundle A)

**Files:**
- Create: `docs/contracts/adapter-interface.md`
- Source of truth: AAL Orchestrator State Machine (runAgent), ADR-001 (status enum), ADR-012 (costEstimate), REQ-008 (config), REQ-009 (credentials)

- [ ] **Step 1: Write the contract doc**

One normative doc, enough that a new adapter is writable from it alone:
- Signature: `async function runAgent({ handoverFilePath, runId, agentId, vaultRoot })` returns `{ reportFilePath, status, costEstimate }`.
- `status` enum: `OK | BLOCKED | RETRYABLE | ERROR` (ADR-001).
- `costEstimate` shape: `{ provider, usd, tokens_in, tokens_out, raw }` (ADR-012).
- Env contract: `AAL_AGENT_ID`, `AAL_VAULT_ROOT` set by orchestrator; adapters cannot override (ADR-002).
- Credentials: from env / secret manager only, never vault (REQ-009).
- Config: declarative per-lane, startup-validated (REQ-008).
- Retry budget: 30 min / 6 retries; backoff per adapter; stalls > 5 min notify Owner (State Machine).
- A minimal no-op adapter example implementing the shape.

- [ ] **Step 2: Verify cross-references resolve**

Run: `rg -n "runAgent|OK \\| BLOCKED|costEstimate" docs/contracts/adapter-interface.md`
Expected: signature, status enum, and costEstimate shape all present.

- [ ] **Step 3: Commit**

```bash
git add docs/contracts/adapter-interface.md
git commit -m "docs: add consolidated adapter-interface contract (Bundle A)"
```

---

## Task 6: Repo skeleton + package.json + SETUP.md (Bundle C)

**Files:**
- Create: `orchestrator/`, `adapters/`, `runs/`, `logs/` (with `.gitkeep`); `schemas/`, `hooks/`, `vault/` already exist from Tasks 3-4.
- Create: `package.json`
- Create: `SETUP.md`
- Source of truth: spec Bundle C; ADR-010 (Lazy Scaffolding governs files INSIDE these dirs; top-level skeleton is fixed).

- [ ] **Step 1: Create the skeleton dirs**

```bash
mkdir -p orchestrator adapters runs logs
for d in orchestrator adapters runs logs; do touch "$d/.gitkeep"; done
```

- [ ] **Step 2: Create package.json**

Orchestrator app manifest (distinct from `.claude/hooks/package.json`). Pin: `ajv`, `ajv-formats`, `gray-matter`, `minimatch`, plus provider SDKs per ADR-001 (`@anthropic-ai/sdk`, `openai`, `@google/generative-ai`). Dev: `jest`. Add `"engines": { "node": ">=20" }`. Scripts: `"test": "jest"`, `"validate:handover": "jest schemas/test"`, `"validate:acl": "jest hooks/test"`.

- [ ] **Step 3: Install + run tests to verify manifest**

Run: `npm install && npm test`
Expected: Tasks 3-4 tests PASS under the new manifest.

- [ ] **Step 4: Write SETUP.md**

Install steps; the three provider credential sets via env vars (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) NEVER in vault (ADR-009/R-15); how to run one sample project Input -> Build -> QA -> UAT end to end (reference the golden run from Task 8).

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json SETUP.md orchestrator/.gitkeep adapters/.gitkeep runs/.gitkeep logs/.gitkeep
git commit -m "feat: orchestrator repo skeleton, pinned package.json, SETUP.md (Bundle C)"
```

---

## Task 7: CI validation workflows (Bundle D)

**Files:**
- Create: `.github/workflows/validate-handover.yml`, `validate-vault-acl.yml`, `validate-phase-registry.yml`, `validate-adr-impact-matrix.yml`, `validate-adr-status-transitions.yml`
- Source of truth: spec Bundle D; existing local gates (`.audit/hooks/pre-push`, `.claude/skills/phase/check-focus-invariant.sh`).

- [ ] **Step 1: validate-handover.yml**

On PRs touching `schemas/**` or `**/handover/**`: `npm ci` then `npm run validate:handover`. Node 20.

- [ ] **Step 2: validate-vault-acl.yml**

On PRs touching `vault/**` or `hooks/**`: `npm ci` then `npm run validate:acl`.

- [ ] **Step 3: validate-phase-registry.yml**

On PRs touching `docs/phase-status/**`: run `.claude/skills/phase/check-focus-invariant.sh`; fail if exit != 0 (enforces one-FOCUS).

- [ ] **Step 4: validate-adr-impact-matrix.yml**

On PRs touching `docs/Obsidian Vault/Agentic Assembly Line/ADR-*.md`: assert `docs/IMPACT-MATRIX.md` changed in the same PR (the "ratification PR must update the matrix" rule). Use `git diff --name-only origin/main...HEAD`.

- [ ] **Step 5: validate-adr-status-transitions.yml**

On the same ADR paths: assert every `**Status:**` value is one of PROPOSED/ACCEPTED/DEPRECATED (ADR Registry rule). Grep-based check, fail on any other token.

- [ ] **Step 6: Lint workflows locally**

Run: `for f in .github/workflows/validate-*.yml; do python -c "import yaml,sys; yaml.safe_load(open('$f')); print('ok', '$f')"; done`
Expected: `ok` for all five.

- [ ] **Step 7: Commit**

```bash
git add .github/workflows/validate-handover.yml .github/workflows/validate-vault-acl.yml .github/workflows/validate-phase-registry.yml .github/workflows/validate-adr-impact-matrix.yml .github/workflows/validate-adr-status-transitions.yml
git commit -m "ci: add five validation workflows (Bundle D)"
```

---

## Task 8: Test strategy doc + golden sample run (Bundle D)

**Files:**
- Create: `docs/test-strategy.md`
- Create: `runs/_golden/` with committed expected handover envelopes + reports
- Source of truth: spec Bundle D; distinct from QA/UAT product policy (ADR-006, ADR-011).

- [ ] **Step 1: Write test-strategy.md**

Cover unit + integration for: orchestrator state machine, adapters (against `docs/contracts/adapter-interface.md`), hooks. State explicitly this governs PLATFORM code, not product output (that is ADR-006/011). Name the golden run as the regression baseline.

- [ ] **Step 2: Build the golden fixture run**

Create `runs/_golden/` with one fixture project carried Input -> Build -> QA -> UAT: committed handover envelopes (each validating against `schemas/handover.schema.json`) + a `cost-report.json` (ADR-012 shape).

- [ ] **Step 3: Validate the golden envelopes against the schema**

Run: `node -e "const Ajv=require('ajv'),f=require('ajv-formats'),fs=require('fs'),m=require('gray-matter'),g=require('glob'); const a=new Ajv();f(a); const v=a.compile(JSON.parse(fs.readFileSync('schemas/handover.schema.json'))); for(const p of g.sync('runs/_golden/**/PHASE-*.md')){if(!v(m(fs.readFileSync(p,'utf8')).data)){console.error('FAIL',p,v.errors);process.exit(1)}} console.log('golden ok')"`
Expected: `golden ok`.

- [ ] **Step 4: Commit**

```bash
git add docs/test-strategy.md runs/_golden
git commit -m "test: add platform test strategy + golden end-to-end fixture run (Bundle D)"
```

---

## Task 9: HANDOFF.md entrypoint (Bundle F)

**Files:**
- Create: `HANDOFF.md`
- Source of truth: spec Bundle F + section 8 open questions.

- [ ] **Step 1: Write HANDOFF.md**

The one doc the coworker opens first. Contents:
- Elevator description (thin Node orchestrator, no inference; 3 providers; vault-mediated handovers).
- Tech stack, pinned (from package.json).
- Build order = the phase ladder (01 COMPLETE; 02 FOCUS Shared Memory; then 03 Input, 04 Build, 05 QA, 06 UAT, 07 Integration).
- Contract map: `schemas/handover.schema.json`, `vault/.vault-acl.json`, `hooks/vault-acl.js`, `docs/contracts/adapter-interface.md`.
- Run command (from SETUP.md).
- Authoritative-source list (spec section 4).
- Open-questions list (spec section 8): note #1 manual-UAT and #4 Gemini provider are now RESOLVED (ADR-006, ADR-001A ratified); remaining open: per-run USD cost cap (#2), orchestrator concurrency/retry/crash-recovery specifics (#3, deferred to Phase 02 kickoff per REQ-006), sandbox mechanism (REQ-007 open decision), credential-store mechanism (REQ-009 open decision), adapter config schema (REQ-008 open decision).

- [ ] **Step 2: Verify the contract-map paths exist**

Run: `for p in schemas/handover.schema.json vault/.vault-acl.json hooks/vault-acl.js docs/contracts/adapter-interface.md SETUP.md; do test -f "$p" && echo "ok $p" || echo "MISSING $p"; done`
Expected: `ok` for all five.

- [ ] **Step 3: Commit**

```bash
git add HANDOFF.md
git commit -m "docs: add HANDOFF.md entrypoint (Bundle F)"
```

---

## Definition of Done (spec section 6)

- [ ] Every Bundle A contract exists as a committed file validated by a test (Tasks 3-5).
- [ ] Every component has a ratified REQ (Bundle B -- DONE 2026-05-31).
- [ ] Fresh clone reaches a runnable orchestrator via SETUP.md (Task 6).
- [ ] Five CI workflows run; golden sample passes (Tasks 7-8).
- [ ] No document contradicts a ratified ADR (Tasks 1-2).
- [ ] HANDOFF.md exists and indexes the package (Task 9).
- [ ] Section 8 open questions resolved or explicitly deferred with owner + date (Task 9).
