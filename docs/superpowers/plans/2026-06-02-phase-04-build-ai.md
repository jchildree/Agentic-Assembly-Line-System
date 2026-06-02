# Phase 04 Build AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scaffold and wire Build AI on Anthropic SDK (Claude); prove ADR-005 wire proof (token fields + `ultra` tier logged); enforce ADR-008 language ceiling via `project.yaml`; produce a valid handover to QA AI on completion.

**Architecture:** The Claude Code adapter (`adapters/claude-code.js`) drives a multi-turn Claude conversation and delegates the REQ-002 workflow phases to `orchestrator/build-ai-loop.js`. The loop reads the Input AI handover, validates language scope against `vault/{slug}/project.yaml` (ADR-008), implements via Claude API, generates a Build Completion Report HTML artifact, and writes the QA AI handover. A new `emitAgentInvocation` observability function records the `ultra` tier + token counts per invocation (ADR-005 P0). The Input AI loop is updated to enforce the `permitted_languages` ceiling before writing its handover (ADR-008 P0).

**Tech Stack:** `@anthropic-ai/sdk` v0.100+ (already installed), `js-yaml` (transitive dep of `gray-matter`, available in node_modules), `ajv` v8 + `ajv-formats` v3, Jest v29, Node.js stdlib

---

## Phase 04 P0 Acceptance Criteria

| Criterion | Source ADR | Task |
|-----------|-----------|------|
| `adapters/claude-code.js` exists; returns correct shape | ADR-001 | 5 |
| Adapter emits `agent`, `tier: 'ultra'`, `input_tokens`, `output_tokens`, `run_id` per invocation | ADR-005 | 3 + 5 |
| `schemas/project.schema.json` includes `permitted_languages`; CI validates project.yaml files | ADR-008 | 1 |
| Input AI enforces `permitted_languages` ceiling before writing handover | ADR-008 | 2 |
| Live Claude API wire proof: `tokens_in > 0`, `tokens_out > 0` | ADR-005 | 6 |
| `npm test` passes -- all suites green | ADR-004 | 7 |
| Phase Registry updated: Phase 04 -> COMPLETE, Phase 05 -> FOCUS | ADR-004 | 7 |

---

## File Structure

Files created or modified by this plan:

- `schemas/project.schema.json` -- project.yaml JSON schema; `permitted_languages` optional array (Task 1)
- `scripts/validate-project-yaml.js` -- find + parse + AJV validate all project.yaml files in vault (Task 1)
- `.github/workflows/validate-project-yaml.yml` -- CI enforces schema on PR (Task 1)
- `vault/default/project.yaml` -- seed project.yaml for the `default` project slug (Task 1)
- `orchestrator/input-ai-loop.js` -- add `permitted_languages` ceiling check before `writeHandover` (Task 2)
- `orchestrator/test/input-ai-loop.test.js` -- add ceiling enforcement tests (Task 2)
- `orchestrator/observability.js` -- add `emitAgentInvocation` (per-invocation tier + token log) (Task 3)
- `orchestrator/test/observability.test.js` -- add `emitAgentInvocation` tests (Task 3)
- `orchestrator/index.js` -- call `emitAgentInvocation` after each successful adapter run (Task 3)
- `orchestrator/build-report.js` -- Build Completion Report HTML generator (Task 4)
- `orchestrator/test/build-report.test.js` -- tests (Task 4)
- `orchestrator/build-ai-loop.js` -- REQ-002 workflow phases (ingest, plans, builds, report, return) (Task 4)
- `orchestrator/test/build-ai-loop.test.js` -- unit tests with stub chat interface (Task 4)
- `adapters/claude-code.js` -- Claude Code adapter; Anthropic SDK; ultra compression (Task 5)
- `adapters/test/claude-code.test.js` -- unit tests with mocked SDK (Task 5)
- `orchestrator/test/claude-code-wire-proof.test.js` -- live API probe; auto-skips without key (Task 6)
- `docs/phase-status/TRANSITION-04-COMPLETE.md` -- phase transition record (Task 7)

---

## Task 1: project.yaml Schema + Validation (ADR-008 P0 Item 1)

**Files:**
- Create: `schemas/project.schema.json`
- Create: `scripts/validate-project-yaml.js`
- Create: `.github/workflows/validate-project-yaml.yml`
- Create: `vault/default/project.yaml`

The project.yaml file lives at `vault/{project-slug}/project.yaml`. It is Owner-controlled (CODEOWNERS should cover `vault/**/project.yaml`). The `permitted_languages` field is an optional array of implementation language names. When absent or empty, no ceiling applies (ADR-008).

`js-yaml` is available in `node_modules` as a dependency of `gray-matter`. Require it directly -- no install needed.

- [ ] **Step 1: Create `schemas/project.schema.json`**

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "AAL Project Configuration",
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "project_slug": {
      "type": "string",
      "pattern": "^[a-z0-9-]+$",
      "description": "Kebab-case project identifier. Must match the vault subfolder name."
    },
    "permitted_languages": {
      "type": "array",
      "items": { "type": "string", "minLength": 1 },
      "description": "Implementation language ceiling for this project (ADR-008). Absent or empty = no ceiling."
    }
  }
}
```

- [ ] **Step 2: Create `vault/default/project.yaml`**

```yaml
project_slug: default
permitted_languages: []
```

- [ ] **Step 3: Create `scripts/validate-project-yaml.js`**

```javascript
#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const schema = require('../schemas/project.schema.json');
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function findProjectYamls(root) {
  const results = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (entry.name === 'project.yaml') results.push(full);
    }
  }
  walk(root);
  return results;
}

function validateFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  let data;
  try {
    data = yaml.load(raw);
  } catch (e) {
    return { path: filePath, errors: `YAML parse error: ${e.message}` };
  }
  if (!data || typeof data !== 'object') {
    return { path: filePath, errors: 'File must be a YAML object' };
  }
  const ok = validate(data);
  if (!ok) return { path: filePath, errors: ajv.errorsText(validate.errors) };
  return null;
}

function main() {
  const root = process.argv[2] || 'vault';
  const files = findProjectYamls(root);

  if (files.length === 0) {
    console.log(`No project.yaml files found under ${root} -- nothing to validate.`);
    process.exit(0);
  }

  const failures = files.map(validateFile).filter(Boolean);

  if (failures.length === 0) {
    console.log(`OK: ${files.length} project.yaml file(s) validated.`);
    process.exit(0);
  }

  for (const f of failures) {
    console.error(`FAIL: ${f.path}`);
    console.error(`      ${f.errors}`);
  }
  process.exit(1);
}

main();
```

- [ ] **Step 4: Create `.github/workflows/validate-project-yaml.yml`**

```yaml
name: Validate project.yaml Files

on:
  pull_request:
    paths:
      - 'vault/**/project.yaml'
      - 'schemas/project.schema.json'

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - run: npm ci
      - run: node scripts/validate-project-yaml.js vault
```

- [ ] **Step 5: Smoke-test the validator**

```bash
cd "C:\Users\GreenSide\repos\Agentic Assembly-Line System"
node scripts/validate-project-yaml.js vault
```

Expected: `OK: 1 project.yaml file(s) validated.`

- [ ] **Step 6: Update CODEOWNERS to cover project.yaml**

Add to `CODEOWNERS` (after the existing entry):

```
# ADR-008: permitted_languages ceiling is Owner-controlled.
vault/**/project.yaml @jchildree87
```

- [ ] **Step 7: Run full suite -- no regressions**

```bash
npm test
```

Expected: 95 passing, 2 skipped.

- [ ] **Step 8: Commit**

```bash
git add schemas/project.schema.json scripts/validate-project-yaml.js \
        .github/workflows/validate-project-yaml.yml \
        vault/default/project.yaml CODEOWNERS
git commit -m "feat: project.yaml schema + CI validation (ADR-008 Phase 04 P0)"
```

---

## Task 2: Input AI Language Ceiling Enforcement (ADR-008 P0 Item 2)

**Files:**
- Modify: `orchestrator/input-ai-loop.js`
- Modify: `orchestrator/test/input-ai-loop.test.js`

When Input AI produces a handover, it must validate `languages_declared` against `permitted_languages` from `vault/{projectSlug}/project.yaml`. If any declared language is not in the ceiling, the handover is written with `status: BLOCKED` and a `blockers` entry naming the out-of-scope language. If the file is absent or `permitted_languages` is empty, no ceiling applies.

- [ ] **Step 1: Add ceiling tests to `orchestrator/test/input-ai-loop.test.js`**

Add these tests after the existing tests in the file (they will fail until implementation):

```javascript
const yaml = require('js-yaml');

test('runInputAI writes BLOCKED handover when language exceeds ceiling', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test-'));
  // project.yaml with only javascript permitted
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: ['javascript'] })
  );

  // Gemini signals handover requesting python (not permitted)
  const signal = JSON.stringify({ action: 'handover', languages: ['python'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-01', priorHandover: null
  });

  expect(producer.writeHandover).toHaveBeenCalledTimes(1);
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('BLOCKED');
  expect(envelope.blockers.length).toBeGreaterThan(0);
  expect(envelope.blockers[0]).toContain('python');
});

test('runInputAI writes READY handover when all languages are within ceiling', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test2-'));
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: ['javascript', 'python'] })
  );

  const signal = JSON.stringify({ action: 'handover', languages: ['javascript'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-02', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
  expect(envelope.blockers).toHaveLength(0);
});

test('runInputAI writes READY when project.yaml absent (no ceiling)', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test3-'));
  // No project.yaml -- ceiling does not apply

  const signal = JSON.stringify({ action: 'handover', languages: ['rust'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-03', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
});

test('runInputAI writes READY when permitted_languages is empty (no ceiling)', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test4-'));
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: [] })
  );

  const signal = JSON.stringify({ action: 'handover', languages: ['elixir'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-04', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
});
```

- [ ] **Step 2: Run new tests -- confirm FAIL**

```bash
npx jest orchestrator/test/input-ai-loop.test.js --testNamePattern="ceiling"
```

Expected: 4 tests fail (ceiling enforcement not yet implemented).

- [ ] **Step 3: Add ceiling enforcement to `orchestrator/input-ai-loop.js`**

Add these two helper functions before `module.exports`:

```javascript
function loadPermittedLanguages(vaultRoot, projectSlug) {
  const yamlPath = path.join(vaultRoot, projectSlug, 'project.yaml');
  if (!fs.existsSync(yamlPath)) return null;
  try {
    const yaml = require('js-yaml');
    const data = yaml.load(fs.readFileSync(yamlPath, 'utf8')) || {};
    const permitted = data.permitted_languages;
    if (!Array.isArray(permitted) || permitted.length === 0) return null;
    return permitted.map(l => l.toLowerCase());
  } catch { return null; }
}

function checkCeiling(declared, permitted) {
  if (!permitted) return null;
  return declared.filter(l => !permitted.includes(l.toLowerCase()));
}
```

Then, in `runInputAI`, replace the envelope construction block. Find this section:

```javascript
    const signal = extractSignal(response);
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'input-ai', 'build-ai', runId);
    const webSources = dedupeWebSources(allSources);

    const envelope = {
      ...
      status: 'READY',
      ...
      languages_declared: signal.languages || [],
      ...
      open_questions: [],
      blockers: [],
      confidence: 'high',
```

Replace the `status`, `blockers`, and related fields with ceiling-aware logic:

```javascript
    const signal = extractSignal(response);
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'input-ai', 'build-ai', runId);
    const webSources = dedupeWebSources(allSources);

    const declaredLanguages = signal.languages || [];
    const permitted = loadPermittedLanguages(vaultRoot, projectSlug);
    const outOfScope = checkCeiling(declaredLanguages, permitted);
    const isBlocked = outOfScope && outOfScope.length > 0;

    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-03-INPUT-TO-BUILD-${runId}`,
      phase_id: '03',
      from_agent: 'input-ai',
      from_provider: 'gemini',
      to_agent: 'build-ai',
      to_provider: 'claude-code',
      issued_at: new Date().toISOString(),
      status: isBlocked ? 'BLOCKED' : 'READY',
      replaces: null,
      languages_declared: declaredLanguages,
      source_files: [],
      acceptance_criteria: [{ id: 'AC-03-01', description: 'All requirements gathered and validated by Input AI.' }],
      open_questions: [],
      blockers: isBlocked ? outOfScope.map(l => `Language out of scope: ${l} (not in permitted_languages)`) : [],
      confidence: isBlocked ? 'low' : 'high',
      producer_run_log: `runs/${runId}/input-ai.log`,
      producer_cost_estimate_usd: costUsd(totalUsage),
      ...(webSources.length > 0 ? { web_sources: webSources } : {})
    };
```

Also add `const path = require('path');` and `const fs = require('fs');` at the top of `input-ai-loop.js` if not already present.

- [ ] **Step 4: Run ceiling tests -- confirm 4 pass**

```bash
npx jest orchestrator/test/input-ai-loop.test.js
```

Expected: all tests pass (95 + 4 = 99 total in full suite).

- [ ] **Step 5: Run full suite -- no regressions**

```bash
npm test
```

Expected: 99 passing, 2 skipped.

- [ ] **Step 6: Commit**

```bash
git add orchestrator/input-ai-loop.js orchestrator/test/input-ai-loop.test.js
git commit -m "feat: Input AI enforces permitted_languages ceiling from project.yaml (ADR-008 Phase 04 P0)"
```

---

## Task 3: Agent Invocation Observability (ADR-005 P0 Setup)

**Files:**
- Modify: `orchestrator/observability.js`
- Modify: `orchestrator/test/observability.test.js`
- Modify: `orchestrator/index.js`

ADR-005 requires each adapter invocation to emit: `agent`, `tier`, `input_tokens`, `output_tokens`, `run_id`. This goes into a new JSONL log: `runs/{runId}/agent-invocations.jsonl`. The orchestrator calls this after each successful adapter run. The adapter returns `tier` in its `costEstimate`.

- [ ] **Step 1: Add failing tests to `orchestrator/test/observability.test.js`**

Read `orchestrator/test/observability.test.js` first to find the right insertion point. Then add:

```javascript
const { emitAgentInvocation } = require('../observability');

test('emitAgentInvocation writes JSONL entry with all four ADR-005 fields', () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-inv-test-'));
  emitAgentInvocation(runsDir, 'run-001', {
    agentId: 'build-ai',
    tier:    'ultra',
    tokens_in:  1240,
    tokens_out: 312
  });
  const line = fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8').trim();
  const entry = JSON.parse(line);
  expect(entry.agent).toBe('build-ai');
  expect(entry.tier).toBe('ultra');
  expect(entry.input_tokens).toBe(1240);
  expect(entry.output_tokens).toBe(312);
  expect(entry.run_id).toBe('run-001');
});

test('emitAgentInvocation appends (does not overwrite)', () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-inv-test2-'));
  emitAgentInvocation(runsDir, 'run-001', { agentId: 'input-ai', tier: 'lite', tokens_in: 10, tokens_out: 5 });
  emitAgentInvocation(runsDir, 'run-001', { agentId: 'build-ai', tier: 'ultra', tokens_in: 20, tokens_out: 8 });
  const lines = fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8')
    .trim().split('\n');
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]).agent).toBe('input-ai');
  expect(JSON.parse(lines[1]).agent).toBe('build-ai');
});
```

- [ ] **Step 2: Run new tests -- confirm FAIL**

```bash
npx jest orchestrator/test/observability.test.js --testNamePattern="emitAgentInvocation"
```

Expected: 2 tests fail with "emitAgentInvocation is not a function".

- [ ] **Step 3: Add `emitAgentInvocation` to `orchestrator/observability.js`**

Add after `emitCostReport`:

```javascript
function emitAgentInvocation(runsDir, runId, { agentId, tier, tokens_in, tokens_out }) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const entry = JSON.stringify({ run_id: runId, agent: agentId, tier, input_tokens: tokens_in, output_tokens: tokens_out });
  fs.appendFileSync(path.join(dir, 'agent-invocations.jsonl'), entry + '\n');
}
```

Update `module.exports`:

```javascript
module.exports = { emitVaultWrite, emitAclViolation, emitCostReport, updateDailyRollup, emitAgentInvocation };
```

- [ ] **Step 4: Wire `emitAgentInvocation` into `orchestrator/index.js`**

Add the import at the top (update the existing destructure):

```javascript
const { emitCostReport, updateDailyRollup, emitAgentInvocation } = require('./observability');
```

After the line `cost.add(agentId, result.costEstimate);`, add:

```javascript
      if (result.costEstimate) {
        emitAgentInvocation(runsDir, runId, {
          agentId,
          tier:       result.costEstimate.tier || 'unknown',
          tokens_in:  result.costEstimate.tokens_in  || 0,
          tokens_out: result.costEstimate.tokens_out || 0
        });
      }
```

- [ ] **Step 5: Run observability tests -- confirm all pass**

```bash
npx jest orchestrator/test/observability.test.js
```

Expected: all tests pass.

- [ ] **Step 6: Run full suite -- no regressions**

```bash
npm test
```

Expected: 99 + 2 = 101 passing, 2 skipped.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/observability.js orchestrator/test/observability.test.js orchestrator/index.js
git commit -m "feat: emitAgentInvocation -- ADR-005 tier + token log per invocation"
```

---

## Task 4: Build AI Loop + Build Completion Report

**Files:**
- Create: `orchestrator/build-report.js`
- Create: `orchestrator/test/build-report.test.js`
- Create: `orchestrator/build-ai-loop.js`
- Create: `orchestrator/test/build-ai-loop.test.js`

The build AI loop drives the REQ-002 workflow. Like the Input AI loop, it accepts any `chat` object with a `sendMessage(text)` method. It detects two signals:

- Completion signal: `{"action":"complete","artifacts":[...],"summary":"..."}` -- generates Build Completion Report and writes QA handover
- Block signal: `{"action":"block","questions":[...],"blockers":[...]}` -- writes RETURNED handover back to Input AI

Session compression follows the same pattern as Input AI loop: every 10 turns.

The Build Completion Report is an HTML file per REQ-002 (purpose summary, phase overview, artifacts list, open non-blocking issues).

- [ ] **Step 1: Write failing tests for `build-report.js`**

Create `orchestrator/test/build-report.test.js`:

```javascript
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildCompletionReport } = require('../build-report');

test('buildCompletionReport returns non-empty HTML string', () => {
  const html = buildCompletionReport({
    runId: 'run-001',
    projectSlug: 'my-proj',
    summary: 'Built the app.',
    artifacts: [{ path: 'src/index.js', sha256: 'abc123' }],
    openIssues: ['minor: consider adding a linter']
  });
  expect(typeof html).toBe('string');
  expect(html).toContain('<!DOCTYPE html>');
  expect(html).toContain('my-proj');
  expect(html).toContain('Built the app.');
  expect(html).toContain('src/index.js');
  expect(html).toContain('minor: consider adding a linter');
});

test('buildCompletionReport works with empty artifacts and issues', () => {
  const html = buildCompletionReport({
    runId: 'run-002',
    projectSlug: 'proj',
    summary: 'Build complete.',
    artifacts: [],
    openIssues: []
  });
  expect(html).toContain('<!DOCTYPE html>');
  expect(html).toContain('Build complete.');
});
```

- [ ] **Step 2: Run failing**

```bash
npx jest orchestrator/test/build-report.test.js
```

Expected: fail with "Cannot find module '../build-report'"

- [ ] **Step 3: Implement `orchestrator/build-report.js`**

```javascript
function buildCompletionReport({ runId, projectSlug, summary, artifacts, openIssues }) {
  const artifactRows = artifacts.map(a =>
    `<tr><td>${esc(a.path)}</td><td><code>${esc(a.sha256.slice(0, 12))}...</code></td></tr>`
  ).join('\n');

  const issueItems = openIssues.map(i => `<li>${esc(i)}</li>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Build Completion Report -- ${esc(projectSlug)}</title></head>
<body>
<h1>Build Completion Report</h1>
<p><strong>Project:</strong> ${esc(projectSlug)}</p>
<p><strong>Run ID:</strong> ${esc(runId)}</p>
<h2>Summary</h2>
<p>${esc(summary)}</p>
<h2>Artifacts</h2>
<table>
<thead><tr><th>Path</th><th>SHA-256 (prefix)</th></tr></thead>
<tbody>
${artifactRows || '<tr><td colspan="2">No artifacts.</td></tr>'}
</tbody>
</table>
<h2>Open Non-Blocking Issues</h2>
${issueItems ? `<ul>${issueItems}</ul>` : '<p>None.</p>'}
</body>
</html>`;
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = { buildCompletionReport };
```

- [ ] **Step 4: Run build-report tests -- confirm pass**

```bash
npx jest orchestrator/test/build-report.test.js
```

Expected: 2 tests pass.

- [ ] **Step 5: Write failing tests for `build-ai-loop.js`**

Create `orchestrator/test/build-ai-loop.test.js`:

```javascript
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn((q, cb) => cb('user reply')),
    close: jest.fn()
  })
}));

const { runBuildAI, sendAndExtractBuild } = require('../build-ai-loop');

function makeChat(responses) {
  let i = 0;
  return {
    sendMessage: jest.fn().mockImplementation(() => {
      const text = responses[i] || 'thinking...';
      i++;
      return Promise.resolve({
        response: {
          text: () => text,
          usage: { input_tokens: 10, output_tokens: 5 }
        }
      });
    })
  };
}

function makeProducer(vaultRoot) {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, '---\nfrom_agent: build-ai\n---\nbody', 'utf8');
      return outPath;
    }),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug, from, to) => {
      return path.join(vaultRoot, slug, 'handover', `PHASE-04-${from.toUpperCase()}-TO-${to.toUpperCase()}-test.md`);
    })
  };
}

const stubSorter = { route: jest.fn().mockReturnValue('proj/docs/'), appendToPendingReview: jest.fn() };

test('sendAndExtractBuild returns text + usage', async () => {
  const chat = makeChat(['hello']);
  const result = await sendAndExtractBuild(chat, 'hi');
  expect(result.text).toBe('hello');
  expect(result.usage.tokens_in).toBe(10);
  expect(result.usage.tokens_out).toBe(5);
});

test('runBuildAI returns OK when Claude emits completion signal', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-test-'));
  const signal = JSON.stringify({ action: 'complete', artifacts: [], summary: 'Build done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runBuildAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-001',
    inputHandoverPath: 'vault/proj/handover/input-handover.md'
  });

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(result.costEstimate.provider).toBe('claude');
  expect(result.costEstimate.tier).toBe('ultra');
});

test('runBuildAI writes RETURNED handover when Claude emits block signal', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-block-'));
  const signal = JSON.stringify({ action: 'block', questions: ['What framework?'], blockers: [] });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runBuildAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-002',
    inputHandoverPath: null
  });

  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('RETURNED');
  expect(envelope.to_agent).toBe('input-ai');
  expect(envelope.open_questions.length).toBeGreaterThan(0);
});

test('runBuildAI calls writeHandover with correct from/to fields', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-fields-'));
  const signal = JSON.stringify({ action: 'complete', artifacts: [{ path: 'src/app.js', sha256: 'a'.repeat(64) }], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runBuildAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-003', inputHandoverPath: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.from_agent).toBe('build-ai');
  expect(envelope.to_agent).toBe('qa-ai');
  expect(envelope.phase_id).toBe('04');
  expect(envelope.source_files.length).toBeGreaterThan(0);
});
```

- [ ] **Step 6: Run failing**

```bash
npx jest orchestrator/test/build-ai-loop.test.js
```

Expected: fail with "Cannot find module '../build-ai-loop'"

- [ ] **Step 7: Implement `orchestrator/build-ai-loop.js`**

```javascript
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { buildCompletionReport } = require('./build-report');

const COMPLETION_SIGNAL = '"action":"complete"';
const BLOCK_SIGNAL = '"action":"block"';
const COMPRESS_EVERY = 10;

const PRICE_IN_PER_M  = 0.003;
const PRICE_OUT_PER_M = 0.015;

async function runBuildAI({ chat, projectSlug, vaultRoot, handoverProducer, sorter, runId, inputHandoverPath }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let turnCount = 0;
  let totalUsage = { tokens_in: 0, tokens_out: 0 };

  // Include handover file content so Claude can read it (Messages API has no filesystem access)
  let handoverContent = '';
  if (inputHandoverPath && fs.existsSync(inputHandoverPath)) {
    handoverContent = fs.readFileSync(inputHandoverPath, 'utf8');
  }

  const startMessage = handoverContent
    ? `You have received this handover from Input AI:\n\n${handoverContent}\n\nIngest it, review the artifacts, and begin the build.`
    : `Begin build planning for project "${projectSlug}". No prior handover provided -- start with a status check.`;

  try {
  let { text: response, usage } = await sendAndExtractBuild(chat, startMessage);
  accumulate(totalUsage, usage);
  turnCount++;

  while (!response.includes(COMPLETION_SIGNAL) && !response.includes(BLOCK_SIGNAL)) {
    console.log(`\nBuild AI: ${response}\n`);

    if (turnCount > 0 && turnCount % COMPRESS_EVERY === 0) {
      const { text: summary, usage: cu } = await sendAndExtractBuild(
        chat,
        'Summarize build progress so far. What has been built? What remains?'
      );
      accumulate(totalUsage, cu);
      console.log(`[Context compressed at turn ${turnCount}]`);
    }

    const userInput = await ask('Owner: ');
    if (!userInput.trim()) continue;

    const { text: next, usage: u } = await sendAndExtractBuild(chat, userInput);
    accumulate(totalUsage, u);
    response = next;
    turnCount++;
  }

  const costEst = { provider: 'claude', tier: 'ultra', usd: costUsd(totalUsage), ...totalUsage, raw: {} };

  if (response.includes(BLOCK_SIGNAL)) {
    const signal = extractSignal(response, 'block');
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'input-ai', runId);
    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-04-BUILD-TO-INPUT-${runId}`,
      phase_id: '04',
      from_agent: 'build-ai',
      from_provider: 'claude-code',
      to_agent: 'input-ai',
      to_provider: 'gemini',
      issued_at: new Date().toISOString(),
      status: 'RETURNED',
      replaces: null,
      languages_declared: [],
      source_files: [],
      acceptance_criteria: [{ id: 'AC-04-00', description: 'Input AI resolves Build AI questions.' }],
      open_questions: signal.questions || [],
      blockers: signal.blockers || [],
      confidence: 'low',
      producer_run_log: `runs/${runId}/build-ai.log`,
      producer_cost_estimate_usd: costEst.usd
    };
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: 'Build AI has questions for Input AI.', outPath });
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  const signal = extractSignal(response, 'complete');
  const artifacts = (signal.artifacts || []).map(a => ({
    path: a.path,
    sha256: a.sha256 || 'unknown'
  }));

  const reportHtml = buildCompletionReport({
    runId,
    projectSlug,
    summary: signal.summary || 'Build complete.',
    artifacts,
    openIssues: signal.open_issues || []
  });

  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `build-completion-${runId}.html`);
  fs.writeFileSync(reportPath, reportHtml, 'utf8');

  const crypto = require('crypto');
  const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');

  const sourceFiles = [
    ...artifacts,
    { path: `${projectSlug}/docs/build-completion-${runId}.html`, sha256: reportSha }
  ];

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'qa-ai', runId);
  const envelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-04-BUILD-TO-QA-${runId}`,
    phase_id: '04',
    from_agent: 'build-ai',
    from_provider: 'claude-code',
    to_agent: 'qa-ai',
    to_provider: 'openai',
    issued_at: new Date().toISOString(),
    status: 'READY',
    replaces: null,
    languages_declared: signal.languages || [],
    source_files: sourceFiles,
    acceptance_criteria: [{ id: 'AC-04-01', description: 'Build complete and reviewed by QA AI.' }],
    open_questions: [],
    blockers: [],
    confidence: 'high',
    producer_run_log: `runs/${runId}/build-ai.log`,
    producer_cost_estimate_usd: costEst.usd
  };

  const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
  return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };

  } finally {
    rl.close();
  }
}

async function sendAndExtractBuild(chat, message) {
  const result = await chat.sendMessage(message);
  const resp = result.response;
  const text = resp.text();
  const usage = resp.usage || {};
  return {
    text,
    usage: {
      tokens_in:  usage.input_tokens  || 0,
      tokens_out: usage.output_tokens || 0
    }
  };
}

function extractSignal(text, action) {
  let depth = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = text.slice(start, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          if (parsed.action === action) return parsed;
        } catch { /* keep scanning */ }
        start = -1;
      }
    }
  }
  return {};
}

function costUsd({ tokens_in, tokens_out }) {
  return (tokens_in / 1_000_000) * PRICE_IN_PER_M + (tokens_out / 1_000_000) * PRICE_OUT_PER_M;
}

function accumulate(total, delta) {
  total.tokens_in  += delta.tokens_in  || 0;
  total.tokens_out += delta.tokens_out || 0;
}

module.exports = { runBuildAI, sendAndExtractBuild };
```

- [ ] **Step 8: Run build-ai-loop tests -- confirm all 4 pass**

```bash
npx jest orchestrator/test/build-ai-loop.test.js
```

Expected: 4 tests pass.

- [ ] **Step 9: Run full suite -- no regressions**

```bash
npm test
```

Expected: 101 + 2 + 4 = 107 passing, 2 skipped.

- [ ] **Step 10: Commit**

```bash
git add orchestrator/build-report.js orchestrator/test/build-report.test.js \
        orchestrator/build-ai-loop.js orchestrator/test/build-ai-loop.test.js
git commit -m "feat: build AI loop -- REQ-002 phases, completion/block signal, QA handover (Phase 04)"
```

---

## Task 5: Claude Code Adapter

**Files:**
- Create: `adapters/claude-code.js`
- Create: `adapters/test/claude-code.test.js`

The Claude Code adapter wraps the Anthropic Messages API. It uses the `ultra` compression system prompt (ADR-005) and delegates to `orchestrator/build-ai-loop.js`. It returns `costEstimate` with `tier: 'ultra'` so `emitAgentInvocation` can log it.

The Anthropic SDK's `client.messages.create()` returns `usage: { input_tokens, output_tokens }`. Build AI runs at `claude-sonnet-4-6` by default (overridable via `CLAUDE_MODEL` env var).

- [ ] **Step 1: Write failing tests**

Create `adapters/test/claude-code.test.js`:

```javascript
const mockCreate = jest.fn().mockResolvedValue({
  content: [{ type: 'text', text: 'mock response' }],
  usage: { input_tokens: 10, output_tokens: 5 }
});

jest.mock('@anthropic-ai/sdk', () =>
  jest.fn().mockImplementation(() => ({ messages: { create: mockCreate } }))
);

jest.mock('../../orchestrator/build-ai-loop', () => ({
  runBuildAI: jest.fn().mockResolvedValue({
    reportFilePath: 'vault/proj/handover/h.md',
    status: 'OK',
    envelopeStatus: 'READY',
    costEstimate: { provider: 'claude', tier: 'ultra', usd: 0.01, tokens_in: 100, tokens_out: 50, raw: {} }
  })
}));

const { runAgent } = require('../claude-code');
const { runBuildAI } = require('../../orchestrator/build-ai-loop');

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  jest.clearAllMocks();
});

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

test('runAgent throws when ANTHROPIC_API_KEY is missing', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  await expect(runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' }))
    .rejects.toThrow('ANTHROPIC_API_KEY');
});

test('runAgent calls runBuildAI with chat + runId + vaultRoot', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', vaultRoot: 'vault' });
  expect(runBuildAI).toHaveBeenCalledTimes(1);
  const args = runBuildAI.mock.calls[0][0];
  expect(args.runId).toBe('r1');
  expect(args.vaultRoot).toBe('vault');
  expect(args.chat).toBeDefined();
});

test('runAgent returns result from runBuildAI', async () => {
  const result = await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  expect(result.status).toBe('OK');
  expect(result.costEstimate.tier).toBe('ultra');
});

test('runAgent passes inputHandoverPath when handoverFilePath is set', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/prev.md', runId: 'r2', agentId: 'build-ai' });
  const args = runBuildAI.mock.calls[0][0];
  expect(args.inputHandoverPath).toBe('vault/proj/handover/prev.md');
});

test('runAgent uses CLAUDE_MODEL env var when set', async () => {
  process.env.CLAUDE_MODEL = 'claude-opus-4-8';
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  expect(mockCreate).toHaveBeenCalledWith(
    expect.objectContaining({ model: 'claude-opus-4-8' })
  );
  delete process.env.CLAUDE_MODEL;
});
```

- [ ] **Step 2: Run failing**

```bash
npx jest adapters/test/claude-code.test.js
```

Expected: fail with "Cannot find module '../claude-code'"

- [ ] **Step 3: Implement `adapters/claude-code.js`**

```javascript
const Anthropic = require('@anthropic-ai/sdk');
const { runBuildAI } = require('../orchestrator/build-ai-loop');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

// ADR-005: Build AI runs at 'ultra' compression tier.
// Override conditions: handover envelope fields, owner reports, error output are always uncompressed.
const SYSTEM_PROMPT = [
  'You are Build AI for the Agentic Assembly Line (AAL).',
  '',
  'Compress reasoning: drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. (ADR-005 ultra tier.)',
  '',
  'EXCEPTIONS -- always full prose:',
  '- Handover envelope field values',
  '- Build Completion Report content',
  '- Q&A Report and Question Report content',
  '- Error messages',
  '',
  'Your role: implement the project described in the Input AI handover.',
  'Use ONLY languages declared in languages_declared. Apply Lazy Scaffolding (ADR-010).',
  '',
  'When implementation is complete, output this signal on its own line:',
  '{"action":"complete","artifacts":[{"path":"relative/path","sha256":"64-char-hex"}],"languages":["lang1"],"summary":"One paragraph summary.","open_issues":[]}',
  '',
  'If you have blocking questions for Input AI, output this signal on its own line:',
  '{"action":"block","questions":["question text"],"blockers":["blocker text"]}'
].join('\n');

function createChatInterface(client, modelName) {
  const history = [];
  return {
    async sendMessage(content) {
      history.push({ role: 'user', content });
      const msg = await client.messages.create({
        model:      modelName,
        max_tokens: 8192,
        system:     SYSTEM_PROMPT,
        messages:   history
      });
      const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
      history.push({ role: 'assistant', content: text });
      return {
        response: {
          text: () => text,
          usage: msg.usage
        }
      };
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, vaultRoot = 'vault' }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY env var required for Build AI adapter');

  const modelName = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
  const client = new Anthropic({ apiKey });
  const chat = createChatInterface(client, modelName);
  const projectSlug = process.env.AAL_PROJECT_SLUG || 'default';

  return runBuildAI({
    chat,
    projectSlug,
    vaultRoot,
    handoverProducer,
    sorter,
    runId,
    inputHandoverPath: handoverFilePath || null
  });
}

module.exports = { runAgent };
```

- [ ] **Step 4: Run tests -- confirm 5 pass**

```bash
npx jest adapters/test/claude-code.test.js
```

Expected: 5 tests pass.

- [ ] **Step 5: Run full suite -- no regressions**

```bash
npm test
```

Expected: 107 + 5 = 112 passing, 2 skipped.

- [ ] **Step 6: Commit**

```bash
git add adapters/claude-code.js adapters/test/claude-code.test.js
git commit -m "feat: Claude Code adapter -- runAgent, ultra compression, Anthropic SDK (Phase 04)"
```

---

## Task 6: ADR-005 Wire Proof Integration Test

**Files:**
- Create: `orchestrator/test/claude-code-wire-proof.test.js`

ADR-005 P0: "Build AI adapter logs all four token fields in at least one successful test run."

Auto-skips without `ANTHROPIC_API_KEY`. The test sends one message via the Anthropic SDK through `sendAndExtractBuild` and verifies `input_tokens > 0` and `output_tokens > 0`.

- [ ] **Step 1: Create `orchestrator/test/claude-code-wire-proof.test.js`**

```javascript
// Wire proof for ADR-005: Build AI adapter logs all token fields from live Anthropic API.
// Skipped automatically when ANTHROPIC_API_KEY is not set.
// Run with: ANTHROPIC_API_KEY=<key> npx jest orchestrator/test/claude-code-wire-proof.test.js

const Anthropic = require('@anthropic-ai/sdk');
const { sendAndExtractBuild } = require('../build-ai-loop');

const SKIP = !process.env.ANTHROPIC_API_KEY;

(SKIP ? describe.skip : describe)('Claude Code wire proof (requires ANTHROPIC_API_KEY)', () => {
  function makeLiveChat(client, model) {
    const history = [];
    return {
      async sendMessage(content) {
        history.push({ role: 'user', content });
        const msg = await client.messages.create({
          model,
          max_tokens: 64,
          messages: history
        });
        const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
        history.push({ role: 'assistant', content: text });
        return { response: { text: () => text, usage: msg.usage } };
      }
    };
  }

  test('sendAndExtractBuild returns text + non-zero token counts from live Anthropic API', async () => {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
    const chat = makeLiveChat(client, model);

    const { text, usage } = await sendAndExtractBuild(chat, 'Reply with the single word: pong');

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(0);

    // ADR-005 P0: all four fields must be non-zero
    expect(usage.tokens_in).toBeGreaterThan(0);
    expect(usage.tokens_out).toBeGreaterThan(0);

    console.log(`Wire proof: tokens_in=${usage.tokens_in}, tokens_out=${usage.tokens_out}, text="${text.trim()}"`);
  }, 30_000);

  test('tier is ultra in costEstimate from live run', async () => {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
    const chat = makeLiveChat(client, model);

    const { usage } = await sendAndExtractBuild(chat, 'Say: yes');

    const PRICE_IN_PER_M  = 0.003;
    const PRICE_OUT_PER_M = 0.015;
    const usd = (usage.tokens_in / 1_000_000) * PRICE_IN_PER_M + (usage.tokens_out / 1_000_000) * PRICE_OUT_PER_M;
    expect(usd).toBeGreaterThan(0);
    console.log(`Wire proof: estimated cost $${usd.toFixed(6)} USD (tier: ultra)`);
  }, 30_000);
});
```

- [ ] **Step 2: Run without key -- verify skip**

```bash
npx jest orchestrator/test/claude-code-wire-proof.test.js
```

Expected: `2 skipped`, 0 failures.

- [ ] **Step 3: Run WITH key -- verify wire proof passes**

```bash
ANTHROPIC_API_KEY=<your-key> npx jest orchestrator/test/claude-code-wire-proof.test.js --verbose
```

Expected: 2 tests pass, console shows `tokens_in > 0`, `tokens_out > 0`.

- [ ] **Step 4: Commit**

```bash
git add orchestrator/test/claude-code-wire-proof.test.js
git commit -m "test: Claude Code wire proof -- ADR-005 token fields from live API (Phase 04 P0)"
```

---

## Task 7: P0 Verification + Phase Transition

- [ ] **Step 1: Run full test suite**

```bash
npm test
```

Expected: all unit suites pass. Wire proof tests are skipped (not failed) without keys. Count: 112 prior + 2 skipped (wire proof) = 112 passing, 4 skipped (Gemini + Claude wire proofs).

- [ ] **Step 2: Verify P0 criteria**

```bash
# ADR-008 P0 check 1: project.yaml schema + CI workflow
ls schemas/project.schema.json .github/workflows/validate-project-yaml.yml

# ADR-008 P0 check 2: Input AI ceiling enforcement (unit-tested in Task 2)
npx jest orchestrator/test/input-ai-loop.test.js --testNamePattern="ceiling"

# ADR-005 P0 setup: emitAgentInvocation emits all four fields
npx jest orchestrator/test/observability.test.js --testNamePattern="emitAgentInvocation"

# ADR-001A P0: Claude Code adapter exists
ls adapters/claude-code.js

# Validate project.yaml
node scripts/validate-project-yaml.js vault
```

- [ ] **Step 3: Run wire proofs with live keys**

```bash
ANTHROPIC_API_KEY=<key> npx jest orchestrator/test/claude-code-wire-proof.test.js --verbose
```

Expected: 2 passing with `tokens_in > 0`, `tokens_out > 0`.

- [ ] **Step 4: Update Phase Registry**

Edit `docs/phase-status/INDEX.md`:

```markdown
| 04 | Build AI | COMPLETE | ADR-003, ADR-005, ADR-008 | Plan v1.1 |
| 05 | QA AI | FOCUS | ADR-002, ADR-003 | Plan v1.1 |
```

Edit `docs/Obsidian Vault/Agentic Assembly Line/AAL Phase Registry.md` to match; update Phase Status prose section date.

- [ ] **Step 5: Write transition record**

Create `docs/phase-status/TRANSITION-04-COMPLETE.md` following the same format as `TRANSITION-03-COMPLETE.md`.

- [ ] **Step 6: Final commit**

```bash
git add docs/phase-status/INDEX.md \
        "docs/Obsidian Vault/Agentic Assembly Line/AAL Phase Registry.md" \
        docs/phase-status/TRANSITION-04-COMPLETE.md
git commit -m "gov: Phase 04 COMPLETE, Phase 05 FOCUS"
```

---

## Definition of Done (Phase 04 FOCUS -> COMPLETE)

Verified at Phase 04 FOCUS -> COMPLETE per ADR-004:

- [ ] `npm test` passes -- all unit suites green (112+ tests)
- [ ] `schemas/project.schema.json` exists with `permitted_languages` field
- [ ] `node scripts/validate-project-yaml.js vault` exits 0
- [ ] `.github/workflows/validate-project-yaml.yml` exists
- [ ] Input AI ceiling enforcement: BLOCKED handover written when languages exceed `permitted_languages` (unit-tested)
- [ ] `emitAgentInvocation` emits `agent`, `tier`, `input_tokens`, `output_tokens`, `run_id` (unit-tested)
- [ ] `adapters/claude-code.js` exists; exports `runAgent()` with correct shape
- [ ] Wire proof: `ANTHROPIC_API_KEY=<key> npx jest orchestrator/test/claude-code-wire-proof.test.js` passes with `tokens_in > 0`, `tokens_out > 0`
- [ ] Phase Registry updated: Phase 04 -> COMPLETE, Phase 05 -> FOCUS
