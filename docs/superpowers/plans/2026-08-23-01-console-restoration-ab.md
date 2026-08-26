# Plan 01 -- Console Restoration Phases A+B

**Status: PARTIAL -- Tasks A2, B1 complete. Tasks A1 (title) and A3 (Inspector layout) remain.**

Done:
- [x] A2: Light mode CSS (`[data-theme="light"]` block in tokens.css)
- [x] B1: NewProjectModal.jsx created and wired

Remaining:
- [ ] A1: Add "OUROBORES" string to WorkHeader.jsx
- [ ] A3: Invert Inspector layout -- log stream full-height, metadata collapses to compact header above

---

**Wave:** 1 (parallel with Plan 02)
**Consumes:** Nothing (pure UI polish on existing components)
**Produces:** Clean console shell -- title "OUROBORES", no transport controls, inverted Inspector
  layout (log stream dominant), light-mode token vars, NewProjectModal, redesigned ProjectsRail.
  Stable ConsoleShell.jsx API that Plan 03 extends with new props.
**Owns exclusively:** app/src/console/*.jsx, app/src/console/*.css, app/src/console/tokens.css

---

**Goal:** Execute phases A (chrome/layout fixes) and B (Projects Rail redesign) from
`docs/superpowers/plans/2026-07-11-ourobores-console-restoration.md`.

**Architecture:** Pure React UI changes. No new IPC, no new dependencies, no new files outside
app/src/console/. Each task ships independently -- commit after every task.

**Tech Stack:** React 18, Electron 31, Vite 5, plain CSS custom properties.

**Gate:** `npx jest app/src` passes + `cd app && npm run build` succeeds after each commit.

---

## Task A1: Fix title + remove transport controls

**Files:**
- Modify: `app/src/console/ProjectsRail.jsx` (line 17 -- "OURO" -> "OUROBORES")
- Modify: `app/src/console/WorkHeader.jsx` (remove prev/play/next, keep LIVE button)
- Modify: `app/src/console/WorkHeader.css` (remove btn-play/btn-prev/btn-next styles)
- Modify: `app/src/console/ConsoleShell.jsx` (remove playing state + useEffect)

- [ ] **Step 1:** In `ProjectsRail.jsx`, change the wordmark text from `"OURO"` to `"OUROBORES"`.

- [ ] **Step 2:** Replace the full content of `WorkHeader.jsx`:

```jsx
import React from 'react';
import { MODULE_TITLES } from './consoleData.js';
import { STATE_NAMES, stateColor } from '../viewmodel/console.js';
import './WorkHeader.css';

export default function WorkHeader({ module, idx, showLive, onLive }) {
  const [title, sub] = MODULE_TITLES[module] || [module, ''];
  const color = stateColor(idx);
  return (
    <div className="oc-workheader">
      <div className="oc-workheader-titles">
        <span className="oc-workheader-title">{title}</span>
        <span className="oc-workheader-sub">{sub}</span>
      </div>
      <div className="oc-workheader-spacer" />
      <div className="oc-workheader-pill">
        <span className="oc-workheader-pill-dot" style={{ background: color, boxShadow: '0 0 8px ' + color }} />
        <span className="oc-workheader-pill-text" style={{ color }}>{STATE_NAMES[idx]}</span>
      </div>
      {showLive && (
        <div className="oc-workheader-controls">
          <button className="oc-workheader-btn oc-workheader-btn-live" onClick={onLive}>LIVE</button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3:** In `WorkHeader.css`, delete all rule blocks that contain `.oc-workheader-btn-play`,
  `.oc-workheader-btn-prev`, `.oc-workheader-btn-next`. Keep `.oc-workheader-btn-live` and
  `.oc-workheader-controls`.

- [ ] **Step 4:** In `ConsoleShell.jsx`:
  - Remove `const [playing, setPlaying] = useState(false)` (line ~31).
  - Remove the playing `useEffect` (lines ~37-42 that call `setManualIdx` on an interval).
  - Update the WorkHeader render to remove the `playing`, `onPrev`, `onPlay`, `onNext` props:

```jsx
<WorkHeader
  module={module}
  idx={idx}
  showLive={manualIdx !== null && running}
  onLive={() => setManualIdx(null)}
/>
```

  - Remove unused `playNextIdx`, `playPrevIdx` imports if no other consumer in the file.

- [ ] **Step 5:** Run the app. Verify "OUROBORES" title, only LIVE button visible in WorkHeader.

- [ ] **Step 6:** Commit.

```bash
git add app/src/console/ProjectsRail.jsx app/src/console/WorkHeader.jsx app/src/console/WorkHeader.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): A1 fix title OUROBORES, remove transport controls from WorkHeader"
```

---

## Task A2: Light mode CSS overrides

**Files:**
- Modify: `app/src/console/tokens.css`

- [ ] **Step 1:** Append a `[data-theme="light"]` block to the end of `tokens.css`:

```css
[data-theme="light"] {
  --oc-bg:          #F5F5FA;
  --oc-bg-header:   #EEEEF5;
  --oc-bg-rail:     #E8E8F2;
  --oc-bg-card:     #FFFFFF;
  --oc-bg-input:    #F0F0F8;
  --oc-bg-active:   #E4E4F0;
  --oc-border:      #D0D0E0;
  --oc-border-card: #CCCCDC;
  --oc-border-card2:#C8C8D8;
  --oc-border-ctl:  #BABACF;
  --oc-text:   #1A1A2E;
  --oc-text-2: #3A3A5C;
  --oc-muted:  #606080;
  --oc-faint:  #9090A8;
  --oc-label:  #8080A0;
}
```

- [ ] **Step 2:** Open Settings -> Appearance -> Light. Verify console shell background shifts.

- [ ] **Step 3:** Commit.

```bash
git add app/src/console/tokens.css
git commit -m "feat(app): A2 light mode --oc-* token overrides"
```

---

## Task A3: Invert Inspector layout (log stream dominant)

**Files:**
- Modify: `app/src/console/Inspector.jsx`
- Modify: `app/src/console/Inspector.css`

- [ ] **Step 1:** Replace the full content of `Inspector.jsx`:

```jsx
import React from 'react';
import { AG } from './consoleData.js';
import { logTailFromLogs, agentLiveStatus } from '../viewmodel/console.js';
import './Inspector.css';

const STATUS_DOT = String.fromCharCode(0x25CF);

export default function Inspector({ agentId, logs, idx, running }) {
  const ag = AG[agentId] || AG.build;
  const status = agentLiveStatus(agentId, idx, running);
  const tail = (logs && logs.length) ? logTailFromLogs(logs.map(l => l.text), 200) : null;
  return (
    <aside className="oc-inspector">
      <div className="oc-insp-header">
        <div className="oc-insp-header-row">
          <span className="oc-insp-kicker" style={{ color: ag.color }}>{ag.kicker}</span>
          <span className="oc-insp-name">{ag.name}</span>
        </div>
        <div className="oc-insp-meta">
          <span className="oc-insp-provider" style={{ color: ag.color }}>{ag.provider}</span>
          <span className="oc-insp-status" style={{ color: ag.color }}>{STATUS_DOT} {status}</span>
        </div>
        <div className="oc-insp-scopes">
          <span className="oc-insp-scope-chip oc-insp-scope-write" title={'Write: ' + ag.write}>
            W: {ag.write.split('  ')[0]}
          </span>
          <span className="oc-insp-scope-chip oc-insp-scope-read" title={'Read: ' + ag.read}>
            R: {ag.read.split('  ')[0]}
          </span>
        </div>
      </div>
      <div className="oc-insp-stream">
        <div className="oc-insp-stream-label">LIVE LOG</div>
        <div className="oc-insp-log">
          {tail ? tail.map((ln, i) => (
            <div key={i} className="oc-insp-log-line" style={{ color: ln.color }}>{ln.text}</div>
          )) : (
            <div className="oc-insp-log-line oc-insp-log-empty">No run output yet</div>
          )}
        </div>
      </div>
    </aside>
  );
}
```

- [ ] **Step 2:** Replace the full content of `Inspector.css`:

```css
.oc-inspector {
  width: 340px;
  min-width: 340px;
  border-left: 1px solid var(--oc-border);
  background: var(--oc-bg-rail);
  display: flex;
  flex-direction: column;
  font-family: var(--oc-font-mono);
  overflow: hidden;
}

.oc-insp-header {
  padding: 12px 14px;
  border-bottom: 1px solid var(--oc-border);
  flex-shrink: 0;
}

.oc-insp-header-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.oc-insp-kicker { font-size: 8px; letter-spacing: 1.5px; flex-shrink: 0; }

.oc-insp-name {
  font-family: var(--oc-font-display);
  font-weight: 700;
  font-size: 13px;
  color: var(--oc-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oc-insp-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.oc-insp-provider {
  font-size: 9px;
  padding: 2px 7px;
  border-radius: 5px;
  background: #0E1420;
  border: 1px solid var(--oc-border-ctl);
}

.oc-insp-status { font-size: 9px; }

.oc-insp-scopes {
  display: flex;
  gap: 5px;
  margin-top: 8px;
  flex-wrap: wrap;
}

.oc-insp-scope-chip {
  font-size: 8px;
  padding: 2px 7px;
  border-radius: 5px;
  max-width: 140px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: default;
}

.oc-insp-scope-write { color: #8AB89A; background: #0A0F0C; border: 1px solid #16241A; }
.oc-insp-scope-read { color: var(--oc-muted); background: var(--oc-bg-input); border: 1px solid var(--oc-border-ctl); }

.oc-insp-stream { flex: 1; display: flex; flex-direction: column; overflow: hidden; padding: 10px 0 0; }

.oc-insp-stream-label {
  font-size: 9px;
  letter-spacing: 1.5px;
  color: var(--oc-label);
  padding: 0 14px 6px;
  flex-shrink: 0;
}

.oc-insp-log {
  flex: 1;
  overflow-y: auto;
  background: #060709;
  border-top: 1px solid var(--oc-border);
  padding: 6px 0;
}

.oc-insp-log-line { font-size: 10px; line-height: 1.65; padding: 0 10px; word-break: break-word; }
.oc-insp-log-empty { color: var(--oc-faint); }
```

- [ ] **Step 3:** Verify: click a canvas node, Inspector shows compact metadata strip and log stream filling remaining height.

- [ ] **Step 4:** Commit.

```bash
git add app/src/console/Inspector.jsx app/src/console/Inspector.css
git commit -m "feat(app): A3 Inspector invert layout -- log stream dominant, metadata compact header"
```

---

## Task B1: New Project modal + ProjectsRail redesign

**Files:**
- Create: `app/src/console/NewProjectModal.jsx`
- Create: `app/src/console/NewProjectModal.css`
- Modify: `app/src/console/ProjectsRail.jsx`
- Modify: `app/src/console/ProjectsRail.css`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1:** Create `NewProjectModal.jsx`:

```jsx
import React from 'react';
import './NewProjectModal.css';

export default function NewProjectModal({
  projectSlug, capUsd, workDir, resumeId, autoAccept, running,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
  onStart, onStop, onPickFolder, onClose,
}) {
  function handleOverlayClick(e) { if (e.target === e.currentTarget) onClose(); }
  return (
    <div className="npm-overlay" onClick={handleOverlayClick}>
      <div className="npm-modal">
        <div className="npm-header">
          <span className="npm-title">NEW PROJECT</span>
          <button className="npm-close" onClick={onClose}>x</button>
        </div>
        <div className="npm-body">
          <label className="npm-label">Project Slug</label>
          <input className="npm-input" placeholder="my-project" value={projectSlug}
            onChange={e => setProjectSlug(e.target.value)} autoFocus />
          <label className="npm-label">Cost Cap (USD)</label>
          <input className="npm-input" placeholder="5.00" value={capUsd}
            onChange={e => setCapUsd(e.target.value)} />
          <label className="npm-label">Work Directory</label>
          <div className="npm-row">
            <input className="npm-input" placeholder="/path/to/project" value={workDir}
              onChange={e => setWorkDir(e.target.value)} />
            <button className="npm-btn-sm" onClick={onPickFolder}>Browse</button>
          </div>
          <label className="npm-label">Resume Run ID <span className="npm-optional">(optional)</span></label>
          <input className="npm-input" placeholder="run-1234567890" value={resumeId}
            onChange={e => setResumeId(e.target.value)} />
          <label className="npm-check">
            <input type="checkbox" checked={autoAccept} onChange={e => setAutoAccept(e.target.checked)} />
            Auto-accept permissions
          </label>
        </div>
        <div className="npm-footer">
          {running ? (
            <button className="npm-btn npm-btn-stop" onClick={() => { onStop(); onClose(); }}>Stop Run</button>
          ) : (
            <button className="npm-btn npm-btn-run" onClick={() => { onStart(); onClose(); }}
              disabled={!projectSlug.trim()}>Start Run</button>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2:** Create `NewProjectModal.css`:

```css
.npm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(4px);
}

.npm-modal {
  background: var(--oc-bg-card);
  border: 1px solid var(--oc-border-card2);
  border-radius: 14px;
  width: 420px;
  max-width: 90vw;
  font-family: var(--oc-font-mono);
  box-shadow: 0 24px 80px rgba(0,0,0,0.7);
}

.npm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--oc-border);
}

.npm-title {
  font-family: var(--oc-font-display);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 2px;
  color: var(--oc-text);
}

.npm-close {
  background: none;
  border: none;
  color: var(--oc-muted);
  font-size: 18px;
  cursor: pointer;
  padding: 2px 6px;
  line-height: 1;
}
.npm-close:hover { color: var(--oc-text); }

.npm-body { padding: 20px; display: flex; flex-direction: column; gap: 8px; }

.npm-label { font-size: 9px; letter-spacing: 1.5px; color: var(--oc-label); margin-top: 4px; }
.npm-optional { color: var(--oc-faint); font-size: 8px; text-transform: none; letter-spacing: 0; }

.npm-input {
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-border-ctl);
  border-radius: 7px;
  padding: 8px 10px;
  color: var(--oc-text);
  font-size: 12px;
  font-family: var(--oc-font-mono);
  outline: none;
  width: 100%;
}
.npm-input:focus { border-color: var(--oc-build); }

.npm-row { display: flex; gap: 8px; }
.npm-row .npm-input { flex: 1; }

.npm-btn-sm {
  background: var(--oc-bg-active);
  border: 1px solid var(--oc-border-ctl);
  border-radius: 7px;
  color: var(--oc-text-2);
  font-family: var(--oc-font-mono);
  font-size: 11px;
  padding: 0 12px;
  cursor: pointer;
  white-space: nowrap;
}

.npm-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--oc-text-2);
  cursor: pointer;
  margin-top: 4px;
}

.npm-footer { padding: 14px 20px 18px; border-top: 1px solid var(--oc-border); }

.npm-btn {
  width: 100%;
  padding: 12px;
  border-radius: 8px;
  font-family: var(--oc-font-mono);
  font-size: 12px;
  letter-spacing: 1.5px;
  cursor: pointer;
  border: none;
}
.npm-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.npm-btn-run { background: var(--oc-build); color: #fff; }
.npm-btn-run:hover:not(:disabled) { filter: brightness(1.1); }
.npm-btn-stop { background: var(--oc-error); color: #fff; }
```

- [ ] **Step 3:** Replace `ProjectsRail.jsx` body with the redesigned version from the source plan
  (lines 643-769 of `docs/superpowers/plans/2026-07-11-ourobores-console-restoration.md`).
  Key changes: removes the old inline `+` toggle form; adds `onNewProject` prop that triggers
  modal; adds history cards with expand/Resume/new-goal interaction; keeps footer run-id + cap bar.

- [ ] **Step 4:** Add new CSS rules to `ProjectsRail.css` (append -- do not replace existing rules):

```css
.oc-projrail-new {
  margin: 0 10px 12px;
  width: calc(100% - 20px);
  padding: 12px 0;
  background: linear-gradient(135deg, #1B3A22, #0E2A30);
  border: 1px solid #2A5A38;
  border-radius: 9px;
  color: var(--oc-build);
  font-family: var(--oc-font-mono);
  font-size: 11px;
  letter-spacing: 2px;
  cursor: pointer;
  transition: filter 0.15s;
}
.oc-projrail-new:hover { filter: brightness(1.15); }
.oc-projrail-history-chevron { font-size: 14px; color: var(--oc-muted); margin-left: auto; }
.oc-projrail-history-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--oc-border);
}
.oc-projrail-history-divider { text-align: center; font-size: 9px; color: var(--oc-faint); letter-spacing: 1px; }
```

- [ ] **Step 5:** In `ConsoleShell.jsx`:
  - Add `import NewProjectModal from './NewProjectModal.jsx';`
  - Add `const [showNewProject, setShowNewProject] = useState(false);`
  - Update ProjectsRail render to pass `onNewProject={() => setShowNewProject(true)}` and remove old form props
  - Add modal render before the closing `</div>` of ConsoleShell:

```jsx
{showNewProject && (
  <NewProjectModal
    projectSlug={projectSlug} capUsd={capUsd} workDir={workDir}
    resumeId={resumeId} autoAccept={autoAccept} running={running}
    setProjectSlug={setProjectSlug} setCapUsd={setCapUsd} setWorkDir={setWorkDir}
    setResumeId={setResumeId} setAutoAccept={setAutoAccept}
    onStart={onStart} onStop={onStop} onPickFolder={onPickFolder}
    onClose={() => setShowNewProject(false)}
  />
)}
```

- [ ] **Step 6:** Run `npx jest app/src && (cd app && npm run build)`. Verify: "+" becomes "NEW PROJECT"
  button, clicking opens modal overlay, filling form and clicking Start Run works end-to-end.

- [ ] **Step 7:** Commit.

```bash
git add app/src/console/NewProjectModal.jsx app/src/console/NewProjectModal.css app/src/console/ProjectsRail.jsx app/src/console/ProjectsRail.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): B1 new project modal, history card two-mode expansion"
```

---

## Verification

```bash
npx jest app/src
cd app && npm run build
```

All tests pass, build succeeds. Manual check:
1. Title "OUROBORES" visible in Projects Rail.
2. WorkHeader shows only the LIVE button (and only when scrubber is offset from live state).
3. Toggle light theme -- console background shifts to pale palette.
4. Select a canvas node -- Inspector shows compact header, full-height log stream.
5. Click "NEW PROJECT" -- modal opens; fill slug + cap; click Start Run -- run starts, modal closes.
6. Click a history card -- expands with Resume and new-goal input.

## Self-Review

- [ ] No placeholder or "TBD" text remains in any modified file.
- [ ] `agentLiveStatus` and `logTailFromLogs` from `viewmodel/console.js` are imported correctly.
- [ ] `String.fromCharCode(0x25CF)` used for the status dot -- no literal U+25CF.
- [ ] No em-dash or smart quote in any file.
- [ ] `playing` state and `playNextIdx`/`playPrevIdx` imports are fully removed from ConsoleShell.
