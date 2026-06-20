# Phase 09: Cost Ledger and Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist a per-run cost ledger with per-agent breakdown, surface cost-cap breaches and UAT failures to the Electron app's resume banner (currently silent), and add a Cost Dashboard tab showing spend history.

**Architecture:** A new `orchestrator/ledger.js` appends one JSON line per terminal run outcome (complete, cap_breach, returned, uat_fail) to `runs/ledger.jsonl`, including the full `cost.report()` lane breakdown. `orchestrator/index.js` calls `appendLedgerEntry` at every exit path and prints a `[AAL] PAUSED <runId>` marker on cap breach and UAT failure (today only mid-pipeline RETURNED handovers print it). `app/main.js` exposes an IPC handler that reads and parses the ledger file; `app/src/CostDashboard.jsx` renders it as a new sidebar tab, reusing the existing tab pattern from `Settings.jsx`.

**Tech Stack:** Node.js (orchestrator), Electron IPC, React (app), JSONL for the ledger, Jest

---

## Context

Existing cost infrastructure already in place -- this phase wires it up, it does not invent it:

- `orchestrator/cost-tracker.js`: `CostTracker` accumulates `_total` and `_lanes[agentId]` USD per run. `report()` returns `{ total_usd, cap_usd, lanes }`.
- `orchestrator/cost-gate.js`: thin wrapper exposing `overCap()`, `record()`, `report()`.
- `orchestrator/run-recovery.js`: `saveFailure`/`saveCheckpoint` write `totalCostUsd` (no lanes) to a per-run snapshot file, but only on pause or cap-breach -- never on a clean `PHASE_COMPLETE`.

Three confirmed gaps this phase closes:

1. **No durable ledger.** Cost data dies with the run; nothing aggregates across runs for a dashboard.
2. **Cost-cap breach is silent.** `orchestrator/index.js` lines 32-37: on `cost.overCap()`, the loop breaks and returns, but no `[AAL] PAUSED` marker or resume hint is ever printed -- the app shows nothing and the user has no idea why the run stopped.
3. **UAT failure does not trigger the resume banner.** `orchestrator/index.js` lines 207-210 prints "UAT FAILED" and a resume hint to console, but never the `[AAL] PAUSED <runId>` marker that `app/src/App.jsx:64-67` regex-matches to set `pausedRunId`. Only mid-pipeline RETURNED handovers (line 127) print that marker today. Result: failed UAT runs show no resume banner in the app -- the user must read console logs and manually type the run ID.

---

## File Map

| File | Action | Change |
|---|---|---|
| `orchestrator/ledger.js` | Create | `appendLedgerEntry`, `readLedger` |
| `orchestrator/test/ledger.test.js` | Create | Append/read round-trip, malformed-line skip |
| `orchestrator/index.js` | Modify | Call `appendLedgerEntry` on all 4 terminal paths; print `[AAL] PAUSED` on cap breach and UAT fail |
| `orchestrator/test/integration.test.js` | Modify | Assert ledger entries written on complete/cap-breach paths |
| `app/main.js` | Modify | `ledger:read` IPC handler |
| `app/preload.js` | Modify | Expose `ledger.read()` |
| `app/src/CostDashboard.jsx` | Create | Run history table, per-agent cost breakdown, running total |
| `app/src/CostDashboard.css` | Create | Dashboard styles |
| `app/src/App.jsx` | Modify | Add Dashboard tab toggle; distinguish resume-banner reason (cap/uat/qa) |

---

## Task 1: Ledger module

**Files:**
- Create: `orchestrator/ledger.js`
- Create: `orchestrator/test/ledger.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/ledger.test.js`:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { appendLedgerEntry, readLedger } = require('../ledger');

function tmpRunsDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aal-runs-'));
}

test('appendLedgerEntry writes a JSON line readable by readLedger', () => {
  const runsDir = tmpRunsDir();
  appendLedgerEntry(runsDir, {
    runId: 'run-1', projectSlug: 'proj', outcome: 'complete',
    totalUsd: 1.23, lanes: { 'input-ai': 0.5, 'build-ai': 0.73 }
  });

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ runId: 'run-1', outcome: 'complete', totalUsd: 1.23 });
});

test('appendLedgerEntry appends without overwriting prior entries', () => {
  const runsDir = tmpRunsDir();
  appendLedgerEntry(runsDir, { runId: 'run-1', projectSlug: 'a', outcome: 'complete', totalUsd: 1, lanes: {} });
  appendLedgerEntry(runsDir, { runId: 'run-2', projectSlug: 'b', outcome: 'cap_breach', totalUsd: 5, lanes: {} });

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(2);
  expect(entries.map(e => e.runId)).toEqual(['run-1', 'run-2']);
});

test('readLedger returns empty array when ledger file does not exist', () => {
  const runsDir = tmpRunsDir();
  expect(readLedger(runsDir)).toEqual([]);
});

test('readLedger skips malformed lines without throwing', () => {
  const runsDir = tmpRunsDir();
  fs.mkdirSync(runsDir, { recursive: true });
  fs.writeFileSync(path.join(runsDir, 'ledger.jsonl'), '{"runId":"run-1","outcome":"complete","totalUsd":1,"lanes":{}}\nnot json\n', 'utf8');

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(1);
  expect(entries[0].runId).toBe('run-1');
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest orchestrator/test/ledger.test.js --no-coverage
```

Expected: FAIL with "Cannot find module '../ledger'"

- [ ] **Step 3: Implement `orchestrator/ledger.js`**

```js
'use strict';

const fs = require('fs');
const path = require('path');

function ledgerPath(runsDir) {
  return path.join(runsDir, 'ledger.jsonl');
}

function appendLedgerEntry(runsDir, entry) {
  fs.mkdirSync(runsDir, { recursive: true });
  const line = JSON.stringify({ timestamp: new Date().toISOString(), ...entry });
  fs.appendFileSync(ledgerPath(runsDir), line + '\n', 'utf8');
}

function readLedger(runsDir) {
  const file = ledgerPath(runsDir);
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const entries = [];
  for (const line of lines) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      continue;
    }
  }
  return entries;
}

module.exports = { appendLedgerEntry, readLedger };
```

Note: `new Date().toISOString()` is fine here -- this runs in the orchestrator Node process, not inside a Workflow script.

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest orchestrator/test/ledger.test.js --no-coverage
```

Expected: 4 passed

- [ ] **Step 5: Commit**

```bash
git add orchestrator/ledger.js orchestrator/test/ledger.test.js
git commit -m "feat(orchestrator): add append-only JSONL cost ledger"
```

---

## Task 2: Wire ledger writes and resume markers into `orchestrator/index.js`

**Files:**
- Modify: `orchestrator/index.js`
- Modify: `orchestrator/test/integration.test.js`

This is the core fix. Four terminal paths need a ledger entry; two of them (cap breach, UAT fail) are also missing the `[AAL] PAUSED` marker the Electron app listens for.

- [ ] **Step 1: Add the import**

At the top of `orchestrator/index.js`, after the `cleanupVault` import:

```js
const { appendLedgerEntry } = require('./ledger');
```

- [ ] **Step 2: Cap breach path -- add ledger entry and resume marker**

Find the cap-breach block (around line 32-37):

```js
      if (cost.overCap()) {
        saveFailure(runsDir, runId, { state, envelopePath, costReport: cost.report(), reason: 'cap_breach' });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        state = advance(state, 'cap');
        break;
      }
```

Replace with:

```js
      if (cost.overCap()) {
        const report = cost.report();
        saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'cap_breach' });
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'cap_breach', totalUsd: report.total_usd, lanes: report.lanes });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        notifyOwner(runsDir, runId, `Cost cap exceeded ($${report.total_usd.toFixed(2)} >= $${report.cap_usd}). Resume with: node orchestrator/index.js --resume ${runId}`);
        console.log(`[AAL] PAUSED ${runId}`);
        state = advance(state, 'cap');
        break;
      }
```

- [ ] **Step 3: Mid-pipeline RETURNED path -- add ledger entry (marker already exists)**

Find the existing RETURNED block (around line 124-129):

```js
      if (isReturned) {
        saveCheckpoint(runsDir, runId, { state, envelopePath, costReport: cost.report() });
        notifyOwner(runsDir, runId, `[${agentId}] returned handover. Resume with: node orchestrator/index.js --resume ${runId}`);
        console.log(`[AAL] PAUSED ${runId}`);
        break;
      }
```

Replace with:

```js
      if (isReturned) {
        const report = cost.report();
        saveCheckpoint(runsDir, runId, { state, envelopePath, costReport: report });
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'returned', totalUsd: report.total_usd, lanes: report.lanes });
        notifyOwner(runsDir, runId, `[${agentId}] returned handover. Resume with: node orchestrator/index.js --resume ${runId}`);
        console.log(`[AAL] PAUSED ${runId}`);
        break;
      }
```

- [ ] **Step 4: CLI block -- UAT fail path gets the marker; both UAT outcomes get a ledger entry**

Find the CLI block's `OWNER_UAT` handling (around line 191-211):

```js
  fn().then(async result => {
    if (result.state === 'OWNER_UAT') {
      const { runOwnerUAT } = require('./uat-create-loop');
      const handoverProducer = require('./handover-producer');
      process.env.AAL_AGENT_ID = 'uat-create';
      const ownerResult = await runOwnerUAT({
        runId,
        projectSlug,
        vaultRoot: 'vault',
        handoverProducer,
        envelopePath: result.envelopePath || null
      });
      if (ownerResult.event === 'pass') {
        cleanupVault('vault', projectSlug);
        console.log('UAT PASSED. Run complete.');
        process.exit(0);
      } else {
        console.log('UAT FAILED. Fail handover written: ' + ownerResult.failHandoverPath);
        console.log('Re-run the pipeline with: node orchestrator/index.js --resume ' + runId);
        process.exit(1);
      }
    } else {
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.state === 'PHASE_COMPLETE' ? 0 : 1);
    }
  }).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
```

Replace with:

```js
  fn().then(async result => {
    const finalReport = result.costReport || { total_usd: 0, lanes: {} };
    if (result.state === 'OWNER_UAT') {
      const { runOwnerUAT } = require('./uat-create-loop');
      const handoverProducer = require('./handover-producer');
      process.env.AAL_AGENT_ID = 'uat-create';
      const ownerResult = await runOwnerUAT({
        runId,
        projectSlug,
        vaultRoot: 'vault',
        handoverProducer,
        envelopePath: result.envelopePath || null
      });
      if (ownerResult.event === 'pass') {
        appendLedgerEntry('runs', { runId, projectSlug, outcome: 'complete', totalUsd: finalReport.total_usd, lanes: finalReport.lanes });
        cleanupVault('vault', projectSlug);
        console.log('UAT PASSED. Run complete.');
        process.exit(0);
      } else {
        appendLedgerEntry('runs', { runId, projectSlug, outcome: 'uat_fail', totalUsd: finalReport.total_usd, lanes: finalReport.lanes });
        console.log('UAT FAILED. Fail handover written: ' + ownerResult.failHandoverPath);
        console.log('Re-run the pipeline with: node orchestrator/index.js --resume ' + runId);
        console.log(`[AAL] PAUSED ${runId}`);
        process.exit(1);
      }
    } else {
      if (result.state === 'PHASE_COMPLETE') {
        appendLedgerEntry('runs', { runId, projectSlug, outcome: 'complete', totalUsd: finalReport.total_usd, lanes: finalReport.lanes });
      }
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.state === 'PHASE_COMPLETE' ? 0 : 1);
    }
  }).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
```

Note: `result.costReport` must exist on the object `executeRun`/`resumeRun` resolve with. Check the return statement at the bottom of `executeRun` -- if it does not already include `costReport: cost.report()`, add it there first (read the function's final return before editing this block).

- [ ] **Step 5: Verify `executeRun`'s terminal return includes `costReport`**

Read `orchestrator/index.js` around the `TERMINAL.has(state)` exit to confirm the return shape. If `costReport` is missing from the returned object, add `costReport: cost.report()` to it so Step 4 above has data to read.

- [ ] **Step 6: Update integration test**

In `orchestrator/test/integration.test.js`, find the test that drives a full run to `PHASE_COMPLETE` and add an assertion that `runs/ledger.jsonl` (in the test's tmp `runsDir`) contains one `complete` entry. Find the cap-breach test (if one exists) and add the equivalent assertion for `cap_breach`. Read the existing test file first to match its tmpdir/fixture helper names exactly.

- [ ] **Step 7: Run full test suite**

```bash
npx jest --no-coverage 2>&1 | tail -10
```

Expected: all pass, no regressions.

- [ ] **Step 8: Commit**

```bash
git add orchestrator/index.js orchestrator/test/integration.test.js
git commit -m "fix(orchestrator): ledger every terminal outcome; surface cap-breach and UAT-fail resume markers"
```

---

## Task 3: Ledger IPC and Cost Dashboard tab

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`
- Create: `app/src/CostDashboard.jsx`
- Create: `app/src/CostDashboard.css`
- Modify: `app/src/App.jsx`

- [ ] **Step 1: Add `ledger:read` IPC handler to `app/main.js`**

Add after the existing `filetree:open-file` handler:

```javascript
  ipcMain.handle('ledger:read', () => {
    const { readLedger } = require(path.join(__dirname, '..', 'orchestrator', 'ledger'));
    try {
      return readLedger(path.join(__dirname, '..', 'runs'));
    } catch {
      return [];
    }
  });
```

- [ ] **Step 2: Expose it in `app/preload.js`**

Add to the contextBridge `aal` object (after `fileTree`):

```javascript
  ledger: {
    read: () => ipcRenderer.invoke('ledger:read')
  },
```

- [ ] **Step 3: Create `app/src/CostDashboard.jsx`**

```jsx
import { useState, useEffect } from 'react';
import './CostDashboard.css';

export default function CostDashboard({ visible }) {
  const [entries, setEntries] = useState([]);

  useEffect(() => {
    if (!visible) return;
    window.aal.ledger.read().then(setEntries);
  }, [visible]);

  if (!visible) return null;

  const total = entries.reduce((sum, e) => sum + (e.totalUsd || 0), 0);
  const lanesTotal = {};
  for (const e of entries) {
    for (const [agent, usd] of Object.entries(e.lanes || {})) {
      lanesTotal[agent] = (lanesTotal[agent] || 0) + usd;
    }
  }

  return (
    <div className="cost-dashboard">
      <div className="cost-dashboard-header">
        <span className="cost-dashboard-title">Cost Dashboard</span>
        <span className="cost-dashboard-total">${total.toFixed(2)} total</span>
      </div>

      <div className="cost-lanes">
        {Object.entries(lanesTotal).map(([agent, usd]) => (
          <div key={agent} className="cost-lane">
            <span className="cost-lane-name">{agent}</span>
            <span className="cost-lane-usd">${usd.toFixed(2)}</span>
          </div>
        ))}
      </div>

      <div className="cost-history">
        {entries.length === 0 && <p className="cost-empty">No runs recorded yet.</p>}
        {entries.slice().reverse().map((e, i) => (
          <div key={i} className={`cost-row cost-outcome-${e.outcome}`}>
            <span className="cost-row-slug">{e.projectSlug}</span>
            <span className="cost-row-outcome">{e.outcome}</span>
            <span className="cost-row-usd">${(e.totalUsd || 0).toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create `app/src/CostDashboard.css`**

```css
.cost-dashboard {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 16px;
  gap: 14px;
}

.cost-dashboard-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.cost-dashboard-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: var(--cyan);
}

.cost-dashboard-total {
  font-family: 'Share Tech Mono', monospace;
  font-size: 14px;
  color: var(--text);
}

.cost-lanes {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.cost-lane {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  min-width: 100px;
}

.cost-lane-name {
  font-size: 9px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
}

.cost-lane-usd {
  font-family: 'Share Tech Mono', monospace;
  font-size: 13px;
  color: var(--text);
}

.cost-history {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cost-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  font-family: 'Share Tech Mono', monospace;
  font-size: 11px;
}

.cost-outcome-complete   { border-color: var(--success); }
.cost-outcome-cap_breach { border-color: var(--danger); }
.cost-outcome-uat_fail   { border-color: var(--warn); }
.cost-outcome-returned   { border-color: var(--warn); }

.cost-row-outcome {
  color: var(--muted);
  text-transform: uppercase;
  font-size: 9px;
  letter-spacing: 1px;
}

.cost-empty {
  color: var(--muted);
  font-size: 12px;
  font-family: 'Share Tech Mono', monospace;
}
```

- [ ] **Step 5: Wire a toggle into `app/src/App.jsx`**

Add import after the `FileTree` import:

```jsx
import CostDashboard from './CostDashboard';
```

Add state after `showFileTree`:

```jsx
  const [showCostDashboard, setShowCostDashboard] = useState(false);
```

Add a toolbar button next to the existing "Files" toggle in `.log-toolbar`:

```jsx
      <button
        className={`btn-panel-toggle${showCostDashboard ? ' btn-panel-toggle-active' : ''}`}
        onClick={() => setShowCostDashboard(v => !v)}
        title="Toggle cost dashboard"
      >
        Costs
      </button>
```

Render it as an alternate to the log panel -- find `<main className="log-panel" ref={logRef}>` and wrap the choice:

```jsx
      {showCostDashboard ? (
        <CostDashboard visible={showCostDashboard} />
      ) : (
        <main className="log-panel" ref={logRef}>
          {/* existing log rendering unchanged */}
        </main>
      )}
```

- [ ] **Step 6: Distinguish resume-banner reason by outcome**

Find the `pausedMatch` regex handler (`App.jsx:64-67`):

```jsx
      const pausedMatch = line.match(/\[AAL\] PAUSED (run-\d+)/);
      if (pausedMatch) {
        setPausedRunId(pausedMatch[1]);
      }
```

The marker alone does not say why. Add a sibling regex for the reason lines already printed (Task 2, Step 2/4) and store it:

```jsx
      const pausedMatch = line.match(/\[AAL\] PAUSED (run-\d+)/);
      if (pausedMatch) {
        setPausedRunId(pausedMatch[1]);
      }
      if (line.includes('Cost cap exceeded')) setPauseReason('Cost cap exceeded');
      else if (line.includes('UAT FAILED')) setPauseReason('UAT failed');
      else if (line.includes('returned handover')) setPauseReason('QA returned blockers');
```

Add the `pauseReason` state near `pausedRunId`:

```jsx
  const [pauseReason, setPauseReason] = useState('');
```

Update the resume banner JSX (`App.jsx:325-330`) to show it:

```jsx
        {pausedRunId && !running && (
          <div className="resume-banner">
            <div className="resume-banner-label">{pauseReason || 'Run paused'}</div>
            <div className="resume-banner-id">{pausedRunId}</div>
```

Reset `pauseReason` alongside `pausedRunId` in `handleResume` and `handleStart`.

- [ ] **Step 7: Build and verify**

```powershell
cd "C:\Users\GreenSide\repos\Agentic Assembly-Line System\app"
npx vite build 2>&1 | tail -5
```

Expected: no errors.

- [ ] **Step 8: Run full test suite**

```powershell
cd "C:\Users\GreenSide\repos\Agentic Assembly-Line System"
npx jest --no-coverage 2>&1 | tail -10
```

Expected: all pass.

- [ ] **Step 9: Commit**

```bash
git add app/main.js app/preload.js app/src/CostDashboard.jsx app/src/CostDashboard.css app/src/App.jsx
git commit -m "feat(app): add Cost Dashboard tab and reason-specific resume banner"
```

---

## Self-Review

**Spec coverage check (against the five P0 exit criteria):**

| Requirement | Task |
|---|---|
| Cost tracked per run | Task 1 (ledger), Task 2 (write on every terminal path) |
| Cost displayed in UI | Task 3 (Cost Dashboard tab) |
| Hard cap enforced and surfaced | Task 2 Step 2 (cap breach now prints `[AAL] PAUSED` + resume hint; cap enforcement itself already existed in `CostGate.overCap()`) |
| Cost breakdown by agent | Task 1 (`lanes` field), Task 3 (`cost-lanes` summary block) |
| QA/UAT failure always surfaces a resume flag | Task 2 Step 4 (UAT fail path now prints `[AAL] PAUSED`); Task 3 Step 6 (banner explains why) |

**Placeholder scan:** None -- all code blocks are complete and runnable.

**Known follow-up (not in this phase):** Dashboard reads the full ledger into memory on every open; fine at current scale (a handful of runs/day), would need pagination if run volume grows by orders of magnitude. Flagged here, not solved here.
