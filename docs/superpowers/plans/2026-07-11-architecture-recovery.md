# Architecture Recovery (Ouroboros Console) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Excise every remaining mock/placeholder business datum from the Ouroboros console renderer and rebind those surfaces to the live IPC-fed state already owned by `App.jsx`, then delete dead legacy components.

**Architecture:** The app is Vite + Electron + React, plain JavaScript. There is NO Zustand, NO TypeScript, NO eslint config -- the ARS spec's assumed stack does not exist here. Per the spec's own Evidence Standard (section 3.1), the discovered authoritative state layer is: `app/preload.js` (`window.aal` IPC bridge) -> `app/src/App.jsx` (lifted useState, the single business-state owner) -> `app/src/viewmodel/*.js` (pure derivation functions, jest-tested) -> `app/src/console/*.jsx` (presentation). All rebinding follows that chain. Spec deviations are recorded in an ADR (Task 2) before any code change.

**Tech Stack:** React 18, Electron 31, Vite 5, Jest (root config via `babel.config.cjs`).

**Spec deviations (documented up front, ratified via Task 2 ADR):**

1. "Zustand store" in the spec == `App.jsx` lifted state + `viewmodel/` pure functions. Creating a Zustand store is forbidden by the spec's own Preservation Rule (working infra MUST NOT be replaced) and Non-Goals (no replacing state approach).
2. DoD build gate `tsc --noEmit` / `eslint` do not exist as scripts. Gate = `npx jest app/src` (from repo root) + `npm run build` (in `app/`).
3. Phase 0 artifacts go in `docs/architecture-recovery/` (subfolder), not loose in `docs/` -- `docs/` already holds 136 files.
4. The stage scrub/play control (`WorkHeader` prev/play/next + `manualIdx`) is a deliberate user-triggered inspection feature with an explicit LIVE button, not a fake-data simulation. It is KEPT and documented -- it never masquerades as live data (`showLive` badge appears when scrubbed).
5. `MemoryModule` vault-zone note counts have NO live IPC source. Adding a new IPC channel is out of scope for this recovery (spec section 2 forbids new IPC abstractions; a new channel is deferred to a follow-up ADR). The fake counts/timestamps are removed and replaced by static ACL reference data. The gap is logged in `mock-data-inventory.md`.

**Stop conditions (spec section 9):** if during any task two files claim ownership of the same business object, or an IPC payload shape contradicts what `App.jsx` expects, HALT, write the conflict into `docs/architecture-recovery/migration-log.md`, and report to the user. Do not add wrapper layers.

**Checkpointing:** after each task's commit, append one line to `docs/architecture-recovery/migration-log.md` (task number, commit hash, what changed). That file doubles as the resume checkpoint -- on re-invocation, read it and resume at the first unlogged task.

**Encoding guard warning (read before every Edit/Write):** the global PreToolUse guard rejects writes containing em-dash, en-dash, or curly quotes -- AND on this Windows setup it misdecodes some safe UTF-8 glyphs into those, so literal U+25CF (filled circle), U+2713 (check mark), and U+2192 (rightwards arrow) ALSO trip it. Rule for all edits: never type those three glyphs literally in any Write/Edit payload; produce them at runtime via `String.fromCharCode(0x25CF)` etc., or leave the existing file bytes untouched by anchoring Edit old_string BEFORE the glyph. Middot (U+00B7) and warning sign (U+26A0) tested safe as literals. Never re-paste `consoleData.js` AG role strings or OTHER_MAP rows (they contain literal em-dashes and curly quotes).

---

## Discovered inventory (Phase 0 evidence, gathered 2026-07-11)

### IPC surface (`app/preload.js` -> `app/main.js`)

| Channel | Kind | Renderer consumer |
|---|---|---|
| `run:start` / `run:stop` / `run:input` | send | `App.jsx` handlers |
| `run:output` / `run:done` | on | `App.jsx` (logs, activeStage, pausedRunId, exitCode) |
| `dialog:pick-folder` | invoke | `App.jsx` handleBrowse |
| `settings:get-key` / `set-key` / `clear-key` | invoke | `Settings.jsx` |
| `filetree:start/stop/event/ready` | invoke/on | `App.jsx` (treeEntries, treeReady) |
| `auth:*`, `auth0:*` | invoke | `App.jsx`, `Onboarding.jsx` |
| `ledger:read` | invoke | `CostsModule.jsx` (to be lifted to `App.jsx`, Task 4) |

### Mock business data remaining (all in `app/src/console/consoleData.js`)

| Export | Consumer | Verdict |
|---|---|---|
| `AG` | `Inspector.jsx`, `CanvasModule.jsx` | Reference data (roles, scopes, colors) EXCEPT `status` field = mock. Status goes live (Task 6). |
| `EDGES`, `NODE_POS`, `NODE_BORDERS`, `RAIL_DEF`, `MODULE_TITLES` | canvas/rail | Pure UI constants. KEEP. |
| `VAULT_ZONES` | `MemoryModule.jsx` | `count`/`latest` fields = mock. Strip (Task 7). |
| `BOT_CARDS` | `BotsModule.jsx` | `status`/`cost` fields = mock; rates = config reference. Rebind (Task 5). |
| `COST_LANES` | `CostsModule.jsx` fallback | Mock. Delete, empty state (Task 5). |
| `OTHER_MAP` | `ConsoleShell.jsx` chats/files | `chats.rows`/`files.rows` = mock; `settings` = dead. Delete rows, keep hints inline (Task 6). |
| `DEFAULT_LOG_TAIL` | `Inspector.jsx` fallback | Mock. Delete, empty state (Task 6). |
| Inspector envelope section | `Inspector.jsx:42-49` | Hardcoded fake filename. Remove (Task 6). |
| MemoryModule ACL audit body | `MemoryModule.jsx:29-31` | Fake violation stats. Replace with static rule text (Task 7). |

### Dead legacy files (no live importer; App renders only Onboarding/Settings/LoadingScreen/ConsoleShell)

`app/src/WalletDashboard.jsx` (+ `.css`), `app/src/LiveRuns.jsx` (+ `.css`), `app/src/CostDashboard.jsx` (+ `.css`), `app/src/FileTree.jsx` (+ `.css`). Verify-then-delete in Task 8. `api/mockBackend.js` and `api/*Client.js` require a consumer grep before touching -- if `Onboarding.jsx`/`Settings.jsx` import them, they stay.

---

### Task 1: Repository health gate + Phase 0 artifacts

**Files:**

- Create: `docs/architecture-recovery/architecture-recovery.md`
- Create: `docs/architecture-recovery/dependency-graph.md`
- Create: `docs/architecture-recovery/ipc-map.md`
- Create: `docs/architecture-recovery/store-inventory.md`
- Create: `docs/architecture-recovery/component-state-audit.md`
- Create: `docs/architecture-recovery/mock-data-inventory.md`
- Create: `docs/architecture-recovery/migration-log.md`

- [ ] **Step 1: Health gate.** Run from repo root and record output verbatim into `architecture-recovery.md`:

```bash
git status --short
cd app && npm install && npm run build
cd .. && npx jest app/src
```

Expected: lockfile exists (`app/package-lock.json` present), build succeeds, jest passes. If build fails, record the failure and STOP -- report to user before any edit (spec 6.1).

- [ ] **Step 2: Write the seven artifact files.** Source content = the "Discovered inventory" section above, expanded per file:
  - `ipc-map.md`: the IPC table above, plus payload shapes read from `app/main.js:150-330` and `app/preload.js`.
  - `store-inventory.md`: `App.jsx` state list (lines 16-38: authenticated, projectSlug, capUsd, resumeId, workDir, autoAccept, running, logs, activeStage, exitCode, waitingInput, theme, accent, showSettings, treeEntries, treeReady, pausedRunId, pauseReason, projectHistory, loadingDone, loaderId) with a business/UI classification column. Business: running, logs, activeStage, exitCode, waitingInput, treeEntries, treeReady, pausedRunId, pauseReason, projectHistory (+ ledgerEntries after Task 4). UI: theme, accent, showSettings, loadingDone, loaderId, plus ConsoleShell locals (module, manualIdx, selected, playing, chatValue).
  - `component-state-audit.md`: one finding -- `CostsModule.jsx` fetches `ledger:read` itself (business state originating in a leaf component); fixed by Task 4. Everything else already flows App.jsx -> props.
  - `mock-data-inventory.md`: the mock table above, plus the vault-zone-counts gap (deviation 5).
  - `dependency-graph.md`: Mermaid graph:

```mermaid
graph TD
    RUNOUT[IPC run:output] -->|line,stream| APP[App.jsx state: logs, activeStage]
    RUNDONE[IPC run:done] -->|exitCode| APP
    TREE[IPC filetree:event/ready] -->|path,event| APP2[App.jsx state: treeEntries, treeReady]
    LEDGER[IPC ledger:read] -->|entries| APP3[App.jsx state: ledgerEntries]
    APP -->|props| SHELL[ConsoleShell]
    APP2 -->|props| SHELL
    APP3 -->|props| SHELL
    SHELL --> CANVAS[CanvasModule]
    SHELL --> COSTS[CostsModule]
    SHELL --> BOTS[BotsModule]
    SHELL --> LISTS[ListModule chats/files]
    SHELL --> INSP[Inspector]
```

  - `migration-log.md`: header + "Task 1 complete" line.
  - `architecture-recovery.md`: narrative -- stack reality, deviations 1-5 from the plan header, health-gate output.

- [ ] **Step 3: Commit.**

```bash
git add docs/architecture-recovery/
git commit -m "docs(recovery): 01 repository audit - phase 0 artifacts"
```

---

### Task 2: ADR for spec deviations

**Files:**

- Create: `docs/Obsidian Vault/Agentic Assembly Line/ADR-014 Console Recovery State Binding.md` (vault-canonical per ADR-013; check `ADR Registry.md` for the next free number first and use that if 014 is taken)
- Modify: `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md` (append row)

- [ ] **Step 1: Check next ADR number.** Read `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md`; use next unused number.

- [ ] **Step 2: Write the ADR** with sections Problem / Evidence / Alternatives Considered / Decision / Consequences / Approval Status. Content: ARS spec assumed Zustand+TS; repo evidence (package.json, src tree) shows plain JS + App.jsx lifted state. Decision: App.jsx is the authoritative store; viewmodel functions are the selector layer; no Zustand introduced. Alternatives: introduce Zustand (rejected: Preservation Rule), leave CostsModule self-fetching (rejected: violates single-owner invariant). Approval Status: PROPOSED (Owner ratifies). ASCII punctuation only.

- [ ] **Step 3: Commit.**

```bash
git add "docs/Obsidian Vault/Agentic Assembly Line/"
git commit -m "docs(adr): console recovery binds to App.jsx state, no Zustand"
```

---

### Task 3: Viewmodel additions (TDD) -- live agent status + bot cards

**Files:**

- Modify: `app/src/viewmodel/console.js`
- Test: `app/src/viewmodel/console.test.js`

- [ ] **Step 1: Write failing tests.** Append to `console.test.js` (match its existing describe/it style; add `agentLiveStatus, botCards` to the existing import from `./console.js`):

```js
describe('agentLiveStatus', () => {
  it('marks the active lane', () => {
    expect(agentLiveStatus('build', 1, true)).toBe('RUNNING');
  });
  it('marks completed lanes DONE', () => {
    expect(agentLiveStatus('input', 1, true)).toBe('DONE');
  });
  it('marks future lanes IDLE', () => {
    expect(agentLiveStatus('qa', 1, true)).toBe('IDLE');
  });
  it('active but not running reads SCRUB', () => {
    expect(agentLiveStatus('build', 1, false)).toBe('SCRUB');
  });
  it('orchestrator dispatches while running', () => {
    expect(agentLiveStatus('orchestrator', 1, true)).toBe('DISPATCHING');
    expect(agentLiveStatus('orchestrator', 1, false)).toBe('IDLE');
  });
  it('vault is always ACL-gated', () => {
    expect(agentLiveStatus('vault', 0, false)).toBe('ACL-GATED');
  });
});

describe('botCards', () => {
  const defs = [{ key: 'input', lane: 'INPUT LANE' }, { key: 'build', lane: 'BUILD LANE' }];
  it('binds status and lane cost from live data', () => {
    const cards = botCards(defs, 1, true, { build: 0.0123 });
    expect(cards[0].status).toBe('DONE');
    expect(cards[1].status).toBe('RUNNING');
    expect(cards[1].cost).toBe('$0.0123');
    expect(cards[0].cost).toBe('$0.0000');
  });
});
```

- [ ] **Step 2: Run, verify fail.** `npx jest app/src/viewmodel/console.test.js` -- expected FAIL: `agentLiveStatus is not a function`.

- [ ] **Step 3: Implement.** Append to `app/src/viewmodel/console.js` (`nodeFlags` already exists in this file):

```js
export function agentLiveStatus(agentId, idx, running) {
  if (agentId === 'vault') return 'ACL-GATED';
  if (agentId === 'orchestrator') return running ? 'DISPATCHING' : 'IDLE';
  const flags = nodeFlags(idx)[agentId];
  if (!flags) return 'IDLE';
  if (flags.done) return 'DONE';
  if (flags.active) return running ? 'RUNNING' : 'SCRUB';
  return 'IDLE';
}

export function botCards(defs, idx, running, laneTotals = {}) {
  return defs.map(d => ({
    ...d,
    status: agentLiveStatus(d.key, idx, running),
    cost: '$' + (Number(laneTotals[d.key]) || 0).toFixed(4),
  }));
}
```

- [ ] **Step 4: Run, verify pass.** `npx jest app/src/viewmodel/console.test.js` -- expected PASS, all suites green.

- [ ] **Step 5: Commit.**

```bash
git add app/src/viewmodel/console.js app/src/viewmodel/console.test.js
git commit -m "feat(app): 03 viewmodel live agent status + bot card derivation"
```

---

### Task 4: Lift ledger state to App.jsx (single owner)

**Files:**

- Modify: `app/src/App.jsx`
- Modify: `app/src/console/ConsoleShell.jsx` (add `ledgerEntries` prop pass-through)
- Modify: `app/src/console/CostsModule.jsx` (consume prop, drop own fetch)

- [ ] **Step 1: Add ledger state to App.jsx.** After the `treeReady` state line (~line 31), add:

```jsx
const [ledgerEntries, setLedgerEntries] = useState([]);
```

After the theme effect (~line 124), add a refresh effect (re-reads when a run ends, mirroring CostsModule's current not-while-running behavior):

```jsx
useEffect(() => {
  if (running) return undefined;
  let live = true;
  if (window.aal?.ledger?.read) {
    Promise.resolve(window.aal.ledger.read())
      .then(list => { if (live) setLedgerEntries(list || []); })
      .catch(() => {});
  }
  return () => { live = false; };
}, [running]);
```

Pass `ledgerEntries={ledgerEntries}` to `<ConsoleShell ...>`.

- [ ] **Step 2: Thread through ConsoleShell.** Add `ledgerEntries` to the destructured props and change the costs branch to `<CostsModule capUsd={capUsd} entries={ledgerEntries} />`.

- [ ] **Step 3: Rewrite CostsModule head.** Replace lines 1-27 with (keep the file's existing `const DOT` middot line as-is; do not retype it):

```jsx
import React from 'react';
import { COST_LANES } from './consoleData.js';
import { walletFromLedger, formatBalance } from '../viewmodel/dashboard.js';
import { costStats, laneBars, LANE_COLORS } from '../viewmodel/console.js';
import './CostsModule.css';

const SEED_USD = 5;

export default function CostsModule({ capUsd, entries = [] }) {
  const wallet = walletFromLedger(SEED_USD, entries);
  const stats = costStats(entries);
  const bars = laneBars(stats.laneTotals);
  const laneNames = Object.keys(bars);
```

The `useState`/`useEffect` fetch block and the `running` prop are deleted; the `COST_LANES` import stays until Task 5 removes the fallback.

- [ ] **Step 4: Verify.** `npx jest app/src` passes; `cd app && npm run build` succeeds.

- [ ] **Step 5: Commit.**

```bash
git add app/src/App.jsx app/src/console/ConsoleShell.jsx app/src/console/CostsModule.jsx
git commit -m "refactor(app): 02 lift ledger read to App.jsx single owner"
```

---

### Task 5: Costs + Bots mock excision and live rebind

**Files:**

- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/BotsModule.jsx`
- Modify: `app/src/console/ConsoleShell.jsx`
- Modify: `app/src/console/consoleData.js`

**Trace (spec 4.2):** `COST_LANES` -> `CostsModule.jsx:82` -> replaced by empty state -> build+jest verify. `BOT_CARDS.status/.cost` -> `BotsModule.jsx` -> replaced by `botCards()` (Task 3) fed from `activeStage`/`ledgerEntries` -> build+jest verify.

- [ ] **Step 1: CostsModule empty state.** Remove the `COST_LANES` import and replace the `: COST_LANES.map(...)` fallback branch (lines 82-92 of the original) with:

```jsx
        }) : (
          <div className="oc-costs-hint">No spend recorded yet {DOT} lanes appear after the first agent invocation</div>
        )}
```

- [ ] **Step 2: Restructure BOT_CARDS in consoleData.js.** Edit the existing export in place: add a `key` field to each card, delete the `status` and `cost` fields, keep every other field (including the middot model strings) byte-identical. Result shape per card: `{ key, lane, name, model, color, border, pillBg, rin, rout }` with keys `'input'`, `'build'`, `'qa'`. Delete the `COST_LANES` export entirely.

- [ ] **Step 3: Rebind BotsModule.** Full replacement, except keep the file's existing `const DOT` middot line verbatim between the imports and the component (do not retype it):

```jsx
import React from 'react';
import { BOT_CARDS } from './consoleData.js';
import { botCards, costStats } from '../viewmodel/console.js';
import './BotsModule.css';

export default function BotsModule({ idx, running, entries = [] }) {
  const { laneTotals } = costStats(entries);
  const cards = botCards(BOT_CARDS, idx, running, laneTotals);
  return (
    <div className="oc-bots">
      <div className="oc-bots-hint">MULTI-PROVIDER FEDERATION {DOT} ADR-001 {DOT} ONE LANE, ONE PROVIDER</div>
      <div className="oc-bots-grid">
        {cards.map(b => (
          <div className="oc-bots-card" key={b.lane} style={{ borderColor: b.border }}>
            <div className="oc-bots-card-top">
              <span className="oc-bots-lane" style={{ color: b.color }}>{b.lane}</span>
              <span
                className="oc-bots-pill"
                style={{ background: b.pillBg, color: b.color, border: `1px solid ${b.border}` }}
              >
                {b.status}
              </span>
            </div>
            <div className="oc-bots-name">{b.name}</div>
            <div className="oc-bots-model">{b.model}</div>
            <div className="oc-bots-divider" />
            <div className="oc-bots-row"><span>in / MTok</span><span className="oc-bots-val">{b.rin}</span></div>
            <div className="oc-bots-row"><span>out / MTok</span><span className="oc-bots-val">{b.rout}</span></div>
            <div className="oc-bots-row oc-bots-row-last"><span>run cost</span><span style={{ color: b.color }}>{b.cost}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Wire in ConsoleShell.** Change the bots branch to `<BotsModule idx={idx} running={running} entries={ledgerEntries} />`.

- [ ] **Step 5: Verify + commit.**

```bash
npx jest app/src && (cd app && npm run build)
git add app/src/console/CostsModule.jsx app/src/console/BotsModule.jsx app/src/console/ConsoleShell.jsx app/src/console/consoleData.js
git commit -m "feat(app): 04 costs/bots live binding, COST_LANES mock removed"
```

---

### Task 6: Inspector + chats/files rebind, OTHER_MAP and DEFAULT_LOG_TAIL excision

**Files:**

- Modify: `app/src/console/Inspector.jsx`
- Modify: `app/src/console/ConsoleShell.jsx`
- Modify: `app/src/console/consoleData.js`

**Trace:** `DEFAULT_LOG_TAIL` -> `Inspector.jsx:10` -> empty-state div. `OTHER_MAP.chats.rows` -> `ConsoleShell.jsx:108` -> live log tail only + empty state. `OTHER_MAP.files.rows` -> `ConsoleShell.jsx:118` -> loading state. `AG.status` -> `Inspector.jsx:18` -> `agentLiveStatus()`. Envelope fake filename -> removed.

- [ ] **Step 1: Rewrite Inspector.** Full replacement (drops DEFAULT_LOG_TAIL and the fake envelope filename section; adds live status; keeps AG reference data). The status dot (U+25CF) is produced at runtime via fromCharCode -- never typed literally (encoding guard warning above):

```jsx
import React from 'react';
import { AG } from './consoleData.js';
import { logTailFromLogs, agentLiveStatus } from '../viewmodel/console.js';
import './Inspector.css';

const STATUS_DOT = String.fromCharCode(0x25CF);

export default function Inspector({ agentId, logs, idx, running }) {
  const ag = AG[agentId] || AG.build;
  const status = agentLiveStatus(agentId, idx, running);
  const tail = (logs && logs.length)
    ? logTailFromLogs(logs.map(l => l.text), 5)
    : null;
  return (
    <aside className="oc-inspector">
      <div className="oc-insp-header">
        <div className="oc-insp-kicker" style={{ color: ag.color }}>{ag.kicker}</div>
        <div className="oc-insp-name">{ag.name}</div>
        <div className="oc-insp-meta">
          <span className="oc-insp-provider" style={{ color: ag.color }}>{ag.provider}</span>
          <span className="oc-insp-status" style={{ color: ag.color }}>{STATUS_DOT} {status}</span>
        </div>
      </div>
      <div className="oc-insp-body">
        <section>
          <div className="oc-insp-label">ROLE</div>
          <div className="oc-insp-role">{ag.role}</div>
        </section>
        <section>
          <div className="oc-insp-label">WRITE SCOPE</div>
          <div className="oc-insp-code oc-insp-code-write">{ag.write}</div>
        </section>
        <section>
          <div className="oc-insp-label">READ SCOPE</div>
          <div className="oc-insp-code oc-insp-code-read">{ag.read}</div>
        </section>
        <section>
          <div className="oc-insp-label">LIVE LOG</div>
          <div className="oc-insp-log">
            {tail ? tail.map((ln, i) => (
              <div key={i} className="oc-insp-log-line" style={{ color: ln.color }}>{ln.text}</div>
            )) : (
              <div className="oc-insp-log-line">No run output yet</div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
```

The `AG` objects' `status` field becomes unused after this; it is pruned in Step 4.

- [ ] **Step 2: ConsoleShell chats/files rebind.** Remove `import { OTHER_MAP } from './consoleData.js';` and add local hint constants above the component (literal middot is safe):

```jsx
const CHATS_HINT = 'AGENT THREADS · live run output tail';
const FILES_HINT = 'WORK DIRECTORY · chokidar live tree';
const EMPTY_COLOR = '#6B6B8A';
```

Replace the chats branch with:

```jsx
          ) : module === 'chats' ? (
            <ListModule
              hint={CHATS_HINT}
              rows={(logs && logs.length)
                ? logTailFromLogs(logs.map(l => l.text), 20)
                    .map(t => ({ label: t.text, meta: 'live', color: t.color }))
                : [{ label: 'No run output yet. Start a run to stream agent activity.', meta: '', color: EMPTY_COLOR }]}
            />
```

Replace the files branch with:

```jsx
          ) : module === 'files' ? (
            <ListModule
              hint={FILES_HINT}
              rows={treeReady
                ? fileRowsFromTree(treeEntries)
                : [{ label: workDir ? 'Indexing work directory...' : 'Pick a work directory to see the live tree', meta: '', color: EMPTY_COLOR }]}
            />
```

Note: `workDir` is already in ConsoleShell's destructured props.

- [ ] **Step 3: Pass Inspector its new props.** Change line 131 to:

```jsx
      {module === 'canvas' && <Inspector agentId={agentId} logs={logs} idx={idx} running={running} />}
```

- [ ] **Step 4: Prune consoleData.js.** Delete the `OTHER_MAP` and `DEFAULT_LOG_TAIL` exports entirely. Remove the `status` field from every `AG` entry (Edit calls must target only the `status: '...'` fragments, never re-paste the role strings -- they contain guard-blocked characters).

- [ ] **Step 5: Verify no dangling references, then build.**

```bash
grep -rn "OTHER_MAP\|DEFAULT_LOG_TAIL\|ag\.status" app/src | grep -v node_modules
npx jest app/src && (cd app && npm run build)
```

Expected: zero hits on the deleted exports. Check `CanvasModule.jsx` too -- if it reads `AG[...].status`, rebind it to `agentLiveStatus` the same way.

- [ ] **Step 6: Commit.**

```bash
git add app/src/console/
git commit -m "feat(app): 04 inspector/chats/files live rebind, OTHER_MAP + DEFAULT_LOG_TAIL removed"
```

---

### Task 7: MemoryModule mock excision

**Files:**

- Modify: `app/src/console/MemoryModule.jsx`
- Modify: `app/src/console/consoleData.js`

**Trace:** `VAULT_ZONES[].count/.latest` -> `MemoryModule.jsx:16,22` -> no live source exists (gap logged, deviation 5) -> fields removed, layout keeps ACL reference data. Fake ACL audit stats (`MemoryModule.jsx:29-31`) -> replaced with static rule text.

- [ ] **Step 1: Strip mock fields from VAULT_ZONES** in consoleData.js. Edit in place: delete the `count` and `latest` fields from every zone, replace the two `NGON Update/` path prefixes with `{slug}/` (matching the notation in `AG` scopes), keep `path`/`color`/`write`/`read` otherwise byte-identical. Result: six zones, each `{ path, color, write, read }`.

- [ ] **Step 2: Edit MemoryModule** (targeted Edits, not full rewrite -- the file's existing middot DOT constant and warning-glyph title line stay untouched). Two edits:

Edit A -- remove the mock count and latest lines. Replace:

```jsx
            <div className="oc-mem-card-top">
              <span className="oc-mem-path" style={{ color: z.color }}>{z.path}</span>
              <span className="oc-mem-count">{z.count} notes</span>
            </div>
```

with:

```jsx
            <div className="oc-mem-card-top">
              <span className="oc-mem-path" style={{ color: z.color }}>{z.path}</span>
            </div>
```

and delete the `<div className="oc-mem-latest">{z.latest}</div>` line.

Edit B -- replace the ACL audit body text. Replace the sentence block containing "0 violations this run" and the "Last blocked" span with:

```jsx
          3 illegal writes in one run halts the offending agent. Live note counts land in a later pass (see migration log).
```

- [ ] **Step 3: Verify + commit.**

```bash
npx jest app/src && (cd app && npm run build)
git add app/src/console/MemoryModule.jsx app/src/console/consoleData.js
git commit -m "feat(app): 04 memory module fake counts removed, ACL reference only"
```

---

### Task 8: Dead code elimination

**Files:**

- Delete (after verification): `app/src/WalletDashboard.jsx`, `app/src/WalletDashboard.css`, `app/src/LiveRuns.jsx`, `app/src/LiveRuns.css`, `app/src/CostDashboard.jsx`, `app/src/CostDashboard.css`, `app/src/FileTree.jsx`, `app/src/FileTree.css`

- [ ] **Step 1: Verify blast radius (Trace Before Delete).**

```bash
grep -rn "WalletDashboard\|LiveRuns\|CostDashboard\|FileTree" app/src --include="*.jsx" --include="*.js" | grep -v node_modules
```

Expected: hits only inside the four dead files themselves (self-imports of their own CSS and WalletDashboard importing LiveRuns). Any hit in App.jsx, ConsoleShell, Onboarding, or Settings = STOP, log to migration-log.md, report.

- [ ] **Step 2: Check api/ coupling.**

```bash
grep -rln "mockBackend\|backendClient\|gatewayClient\|liveBackend" app/src --include="*.jsx" | grep -v node_modules
```

If the ONLY jsx consumers of `api/liveBackend.js` were the deleted dashboards, delete `app/src/api/liveBackend.js` + `liveBackend.test.js` too. `mockBackend.js`, `backendClient.js`, `gatewayClient.js` stay if `Onboarding.jsx` or `Settings.jsx` import them (verify first; log the verdict in `mock-data-inventory.md`).

- [ ] **Step 3: Delete confirmed-dead files.**

- [ ] **Step 4: Verify + commit.**

```bash
npx jest app/src && (cd app && npm run build)
git add -A app/src
git commit -m "chore(app): 06 delete dead legacy dashboards (wallet, live runs, cost, file tree)"
```

---

### Task 9: Final verification + closeout

- [ ] **Step 1: Full mock sweep (spec search inventory), scoped to live console code:**

```bash
grep -rn "fake\|mock\|demo\|sample\|placeholder\|TODO\|FIXME\|HACK\|Math.random(" app/src/console app/src/App.jsx | grep -v node_modules | grep -v "\.test\."
```

Expected: no business-data mocks. `Math.random` in decorative loaders (`OrganicLoader`, `LoadingScreen`) is UI animation, not business state -- permitted.

- [ ] **Step 2: Full gate.**

```bash
npx jest app/src
cd app && npm run build
```

Expected: all tests pass, vite build clean.

- [ ] **Step 3: Close out migration-log.md.** Record every commit hash; mark DoD items: single owner = App.jsx, no floating telemetry in leaf components, each IPC channel has one consumer chain per ipc-map.md, build green. Note deferred item: live vault-zone counts need a new `vault:zones` IPC channel + its own ADR.

- [ ] **Step 4: Final commit.**

```bash
git add docs/architecture-recovery/
git commit -m "docs(recovery): 06 migration log closeout, DoD verified"
```

---

## Verification matrix (spec addendum 4, adapted to real tooling)

| Requirement | Verification |
|---|---|
| IPC -> state | ipc-map.md channel table vs `App.jsx` handlers (Task 1) |
| State -> UI | props chain in dependency-graph.md; no leaf component fetches (Task 4) |
| No mock business state | Task 9 Step 1 grep sweep |
| No duplicate owners | store-inventory.md single-owner column |
| Build success | `cd app && npm run build` |
| Tests | `npx jest app/src` |
| Type safety / lint | N/A -- not configured (deviation 2, ADR Task 2) |

## Architecture invariants (hold before and after every task)

1. Every business object has exactly one owner: `App.jsx`.
2. Console components never originate business data -- props or viewmodel derivations only.
3. IPC results land in `App.jsx` state before any component reads them.
4. `viewmodel/` stays pure (no React, no fetch, no window).
5. Components never call `window.aal` directly except `App.jsx` / `Onboarding.jsx` / `Settings.jsx` (pre-existing, documented owners).

## No silent refactoring

No renames, no folder moves, no dependency changes, no formatting of untouched files. Everything not listed in a task's Files section stays byte-identical.
