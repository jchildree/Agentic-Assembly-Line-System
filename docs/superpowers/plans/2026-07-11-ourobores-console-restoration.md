# Ourobores Console Restoration - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore and complete all broken/stub areas of the Ourobores Electron console after the Claude design update, across four independent phases.

**Architecture:** Pure React UI fixes in Phase A and B require no new IPC. Phase C adds three new IPC channels (shell open, memory CRUD, chat log persistence). Phase D re-wires the wallet Top-Up to the existing Auth0+Stripe server. Each phase ships independently -- commit after every task.

**Tech Stack:** React 18, Electron (contextBridge IPC), Vite, CSS custom properties, Stripe SDK (already installed), Auth0 JWT (already wired in preload.js)

**Note on scope split:** Phases A and B are pure UI (no new IPC). Phase C adds IPC. Phase D adds Stripe server wiring. These can be executed as separate branches if preferred.

---

## Phase A: Chrome and Layout Fixes

Files touched in this phase:
- Modify: `app/src/console/ProjectsRail.jsx` (line 17 -- title fix)
- Modify: `app/src/console/WorkHeader.jsx` (remove transport controls)
- Modify: `app/src/console/WorkHeader.css` (remove control styles)
- Modify: `app/src/console/ConsoleShell.jsx` (remove playing state + props)
- Modify: `app/src/console/Inspector.jsx` (invert layout)
- Modify: `app/src/console/Inspector.css` (invert layout styles)
- Modify: `app/src/console/tokens.css` (light mode vars)

---

### Task A1: Fix title and remove transport controls

**Context:** `ProjectsRail.jsx:17` hardcodes "OURO". WorkHeader has prev/play/next buttons that manually cycle pipeline stage -- the user said remove all three since stage is driven automatically. The LIVE button (returns from scrubber to live state) stays because the CanvasModule scrubber still lets you click past stages.

**Files:**
- Modify: `app/src/console/ProjectsRail.jsx`
- Modify: `app/src/console/WorkHeader.jsx`
- Modify: `app/src/console/WorkHeader.css`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1: Fix title in ProjectsRail.jsx**

In `app/src/console/ProjectsRail.jsx`, change line 17:
```jsx
// Before:
<div className="oc-projrail-wordmark">OURO</div>
// After:
<div className="oc-projrail-wordmark">OUROBORES</div>
```

- [ ] **Step 2: Remove transport controls from WorkHeader.jsx**

Replace the entire file contents:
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
        <span
          className="oc-workheader-pill-dot"
          style={{ background: color, boxShadow: '0 0 8px ' + color }}
        />
        <span className="oc-workheader-pill-text" style={{ color }}>
          {STATE_NAMES[idx]}
        </span>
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

- [ ] **Step 3: Remove transport control styles from WorkHeader.css**

Open `app/src/console/WorkHeader.css` and delete all blocks containing `.oc-workheader-btn` EXCEPT the `.oc-workheader-btn-live` block. Keep `.oc-workheader-controls`, `.oc-workheader-btn-live`. Remove `.oc-workheader-btn-play` and the base `.oc-workheader-btn` block if it only styled prev/next/play.

- [ ] **Step 4: Remove playing state from ConsoleShell.jsx**

In `app/src/console/ConsoleShell.jsx`:

a) Remove the `playing` useState (line 31) and the playing useEffect (lines 37-42).

b) Update the WorkHeader render to remove unused props:
```jsx
// Before:
<WorkHeader
  module={module}
  idx={idx}
  playing={playing}
  onPrev={() => setManualIdx(playPrevIdx(idx))}
  onPlay={() => setPlaying(p => !p)}
  onNext={() => setManualIdx(playNextIdx(idx))}
  showLive={manualIdx !== null && running}
  onLive={() => { setManualIdx(null); setPlaying(false); }}
/>
// After:
<WorkHeader
  module={module}
  idx={idx}
  showLive={manualIdx !== null && running}
  onLive={() => setManualIdx(null)}
/>
```

c) Remove unused imports at top: `playNextIdx`, `playPrevIdx` from viewmodel import if not used elsewhere.

- [ ] **Step 5: Run the app and verify**

```bash
cd "app" && npm run dev
```

Confirm: title reads "OUROBORES", WorkHeader shows only the LIVE button (when scrubber is used), no prev/play/next buttons.

- [ ] **Step 6: Commit**

```bash
git add app/src/console/ProjectsRail.jsx app/src/console/WorkHeader.jsx app/src/console/WorkHeader.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): A1 fix title OUROBORES, remove transport controls from WorkHeader"
```

---

### Task A2: Light mode CSS

**Context:** `App.css` has `[data-theme="light"]` but only covers `--bg/--surface/--border/--text`. The entire console uses `--oc-*` vars from `tokens.css` which has no light overrides -- so toggling light mode does nothing visible in the console.

**Files:**
- Modify: `app/src/console/tokens.css`

- [ ] **Step 1: Add light mode overrides to tokens.css**

Append to the end of `app/src/console/tokens.css`:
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
  --oc-muted:  #6060808;
  --oc-faint:  #9090A8;
  --oc-label:  #8080A0;
}
```

- [ ] **Step 2: Verify**

Open Settings -> Appearance -> Light. Confirm the console shell background shifts to a light palette.

- [ ] **Step 3: Commit**

```bash
git add app/src/console/tokens.css
git commit -m "feat(app): A2 light mode --oc-* token overrides"
```

---

### Task A3: Invert Inspector layout (chat stream dominant)

**Context:** Inspector right panel currently devotes most height to metadata (Role, Write Scope, Read Scope) with only 5 log lines at the bottom. Invert: compact the metadata into a header strip, let the log stream fill the remaining space with scroll.

**Files:**
- Modify: `app/src/console/Inspector.jsx`
- Modify: `app/src/console/Inspector.css`

- [ ] **Step 1: Rewrite Inspector.jsx**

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
    ? logTailFromLogs(logs.map(l => l.text), 200)
    : null;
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

- [ ] **Step 2: Rewrite Inspector.css**

Replace the entire file:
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

.oc-insp-kicker {
  font-size: 8px;
  letter-spacing: 1.5px;
  flex-shrink: 0;
}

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

.oc-insp-status {
  font-size: 9px;
}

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

.oc-insp-scope-write {
  color: #8AB89A;
  background: #0A0F0C;
  border: 1px solid #16241A;
}

.oc-insp-scope-read {
  color: var(--oc-muted);
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-border-ctl);
}

/* Stream section fills remaining space */
.oc-insp-stream {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 10px 0 0;
}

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

.oc-insp-log-line {
  font-size: 10px;
  line-height: 1.65;
  padding: 0 10px;
  word-break: break-word;
}

.oc-insp-log-empty {
  color: var(--oc-faint);
}
```

- [ ] **Step 3: Verify**

Run app. Select any agent node on Canvas. Inspector right panel should show compact header (kicker + name + provider + W/R chips in ~80px) with the log stream filling the rest.

- [ ] **Step 4: Commit**

```bash
git add app/src/console/Inspector.jsx app/src/console/Inspector.css
git commit -m "feat(app): A3 Inspector invert layout -- log stream dominant, metadata compact header"
```

---

## Phase B: Projects Rail Redesign

Files touched in this phase:
- Create: `app/src/console/NewProjectModal.jsx`
- Create: `app/src/console/NewProjectModal.css`
- Modify: `app/src/console/ProjectsRail.jsx`
- Modify: `app/src/console/ProjectsRail.css`
- Modify: `app/src/console/ConsoleShell.jsx` (pass onOpenNewProject)
- Modify: `app/src/App.jsx` (pass modal open handler)

---

### Task B1: New Project modal

**Context:** The `+` button in ProjectsRail is a tiny inline toggle. Replace it with a large "NEW PROJECT" button that opens a Settings-style modal overlay. The modal contains the project form (slug, cap, workDir, autoAccept, run). This frees the rail of inline form sprawl.

**Files:**
- Create: `app/src/console/NewProjectModal.jsx`
- Create: `app/src/console/NewProjectModal.css`

- [ ] **Step 1: Create NewProjectModal.jsx**

```jsx
import React from 'react';
import './NewProjectModal.css';

export default function NewProjectModal({
  projectSlug, capUsd, workDir, resumeId, autoAccept, running,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
  onStart, onStop, onPickFolder, onClose,
}) {
  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) onClose();
  }

  return (
    <div className="npm-overlay" onClick={handleOverlayClick}>
      <div className="npm-modal">
        <div className="npm-header">
          <span className="npm-title">NEW PROJECT</span>
          <button className="npm-close" onClick={onClose}>x</button>
        </div>
        <div className="npm-body">
          <label className="npm-label">Project Slug</label>
          <input
            className="npm-input"
            placeholder="my-project"
            value={projectSlug}
            onChange={e => setProjectSlug(e.target.value)}
            autoFocus
          />
          <label className="npm-label">Cost Cap (USD)</label>
          <input
            className="npm-input"
            placeholder="5.00"
            value={capUsd}
            onChange={e => setCapUsd(e.target.value)}
          />
          <label className="npm-label">Work Directory</label>
          <div className="npm-row">
            <input
              className="npm-input"
              placeholder="/path/to/project"
              value={workDir}
              onChange={e => setWorkDir(e.target.value)}
            />
            <button className="npm-btn-sm" onClick={onPickFolder}>Browse</button>
          </div>
          <label className="npm-label">Resume Run ID <span className="npm-optional">(optional)</span></label>
          <input
            className="npm-input"
            placeholder="run-1234567890"
            value={resumeId}
            onChange={e => setResumeId(e.target.value)}
          />
          <label className="npm-check">
            <input
              type="checkbox"
              checked={autoAccept}
              onChange={e => setAutoAccept(e.target.checked)}
            />
            Auto-accept permissions
          </label>
        </div>
        <div className="npm-footer">
          {running ? (
            <button className="npm-btn npm-btn-stop" onClick={() => { onStop(); onClose(); }}>Stop Run</button>
          ) : (
            <button
              className="npm-btn npm-btn-run"
              onClick={() => { onStart(); onClose(); }}
              disabled={!projectSlug.trim()}
            >
              Start Run
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create NewProjectModal.css**

```css
.npm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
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
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.7);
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

.npm-body {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.npm-label {
  font-size: 9px;
  letter-spacing: 1.5px;
  color: var(--oc-label);
  margin-top: 4px;
}

.npm-optional {
  color: var(--oc-faint);
  font-size: 8px;
  text-transform: none;
  letter-spacing: 0;
}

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

.npm-row {
  display: flex;
  gap: 8px;
}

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

.npm-footer {
  padding: 14px 20px 18px;
  border-top: 1px solid var(--oc-border);
}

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

.npm-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.npm-btn-run {
  background: var(--oc-build);
  color: #fff;
}

.npm-btn-run:hover:not(:disabled) { filter: brightness(1.1); }

.npm-btn-stop {
  background: var(--oc-error);
  color: #fff;
}
```

- [ ] **Step 3: Wire modal into ProjectsRail.jsx**

Replace ProjectsRail entirely:
```jsx
import React from 'react';
import './ProjectsRail.css';

export default function ProjectsRail({
  running, projectSlug, activeLabel, exitCode, pausedRunId, capPctValue, capUsd,
  projectHistory, onNewProject, onResume, onStop, onSelectHistory,
}) {
  const history = (projectHistory || []).map(h => (typeof h === 'string' ? { slug: h, workDir: '', lastRun: '' } : h));
  const [expandedSlug, setExpandedSlug] = React.useState(null);
  const [goalText, setGoalText] = React.useState('');

  function handleHistoryClick(slug) {
    setExpandedSlug(prev => prev === slug ? null : slug);
    setGoalText('');
  }

  function handleHistoryResume(entry) {
    onSelectHistory(entry, 'resume');
    setExpandedSlug(null);
  }

  function handleHistoryNewGoal(entry) {
    onSelectHistory(entry, 'new-goal', goalText);
    setExpandedSlug(null);
    setGoalText('');
  }

  return (
    <div className="oc-projrail">
      <div className="oc-projrail-head">
        <div className="oc-projrail-wordmark">OUROBORES</div>
        <div className="oc-projrail-subline">Agentic Assembly Line - v1.1</div>
      </div>

      <div className="oc-projrail-sectionrow">
        <span className="oc-projrail-sectionlabel">PROJECTS</span>
      </div>

      <button className="oc-projrail-new" onClick={onNewProject}>
        + NEW PROJECT
      </button>

      <div className="oc-projrail-list">
        {running && (
          <div className="oc-projrail-card is-active">
            <span className="oc-projrail-card-bar" />
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || 'run'}</span>
              <span className="oc-projrail-dot" />
            </div>
            <div className="oc-projrail-card-sub">{activeLabel}</div>
            <button className="oc-projrail-btn oc-projrail-btn-stop" onClick={onStop}>Stop</button>
          </div>
        )}

        {!running && exitCode != null && (
          <div className="oc-projrail-card">
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || 'run'}</span>
              <span
                className="oc-projrail-chip"
                style={{ color: exitCode === 0 ? '#39B549' : '#FF6060', borderColor: exitCode === 0 ? '#2A6B33' : '#7A2A2A' }}
              >
                {exitCode === 0 ? 'DONE' : 'ABORTED (exit ' + exitCode + ')'}
              </span>
            </div>
          </div>
        )}

        {pausedRunId && (
          <div className="oc-projrail-card">
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || pausedRunId}</span>
              <span className="oc-projrail-chip">PAUSED</span>
            </div>
            <button className="oc-projrail-btn oc-projrail-btn-run" onClick={onResume}>Resume</button>
          </div>
        )}

        {history.map(entry => (
          <div key={entry.slug} className={'oc-projrail-card oc-projrail-card-history' + (expandedSlug === entry.slug ? ' is-expanded' : '')}>
            <div className="oc-projrail-card-top" onClick={() => handleHistoryClick(entry.slug)} style={{ cursor: 'pointer' }}>
              <span className="oc-projrail-card-title muted">{entry.slug}</span>
              <span className="oc-projrail-history-chevron">{expandedSlug === entry.slug ? '-' : '+'}</span>
            </div>
            {expandedSlug === entry.slug && (
              <div className="oc-projrail-history-actions">
                <button className="oc-projrail-btn oc-projrail-btn-run" onClick={() => handleHistoryResume(entry)}>
                  Resume
                </button>
                <div className="oc-projrail-history-divider">or</div>
                <input
                  className="oc-projrail-input"
                  placeholder="What do you want to do?"
                  value={goalText}
                  onChange={e => setGoalText(e.target.value)}
                />
                <button
                  className="oc-projrail-btn oc-projrail-btn-run"
                  onClick={() => handleHistoryNewGoal(entry)}
                  disabled={!goalText.trim()}
                >
                  Start
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="oc-projrail-foot">
        <div className="oc-projrail-runrow">
          <span>RUN</span>
          <span className="oc-projrail-runid">
            {running ? (projectSlug || '') : (exitCode != null ? 'exit ' + exitCode : 'idle')}
          </span>
        </div>
        <div>
          <div className="oc-projrail-caprow">
            <span>COST CAP</span>
            <span className="oc-projrail-capval">${capUsd}</span>
          </div>
          <div className="oc-projrail-captrack">
            <div className="oc-projrail-capfill" style={{ width: capPctValue }} />
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Add NEW PROJECT button styles to ProjectsRail.css**

Add these rules (keep all existing rules, just add):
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

.oc-projrail-card-history { cursor: default; }

.oc-projrail-history-chevron {
  font-size: 14px;
  color: var(--oc-muted);
  margin-left: auto;
}

.oc-projrail-history-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--oc-border);
}

.oc-projrail-history-divider {
  text-align: center;
  font-size: 9px;
  color: var(--oc-faint);
  letter-spacing: 1px;
}
```

- [ ] **Step 5: Update ConsoleShell.jsx to wire modal + history**

In `app/src/console/ConsoleShell.jsx`:

a) Add import:
```jsx
import NewProjectModal from './NewProjectModal.jsx';
```

b) Add state:
```jsx
const [showNewProject, setShowNewProject] = useState(false);
```

c) Update ProjectsRail props (remove old form props, add new ones):
```jsx
<ProjectsRail
  running={running}
  projectSlug={projectSlug}
  capUsd={capUsd}
  projectHistory={projectHistory}
  activeLabel={pauseReason || LABELS[idx] || ''}
  exitCode={exitCode}
  pausedRunId={pausedRunId}
  capPctValue={capPct(0, capUsd)}
  onNewProject={() => setShowNewProject(true)}
  onStop={onStop}
  onResume={onResume}
  onSelectHistory={(entry, mode, goal) => {
    setProjectSlug(entry.slug);
    if (entry.workDir) setWorkDir(entry.workDir);
    if (mode === 'resume') {
      onResume();
    } else {
      if (goal) {
        onSendInput(goal);
      }
      onStart();
    }
    setShowNewProject(false);
  }}
/>
```

d) Render the modal below ConsoleShell JSX (before closing tag):
```jsx
{showNewProject && (
  <NewProjectModal
    projectSlug={projectSlug}
    capUsd={capUsd}
    workDir={workDir}
    resumeId={resumeId}
    autoAccept={autoAccept}
    running={running}
    setProjectSlug={setProjectSlug}
    setCapUsd={setCapUsd}
    setWorkDir={setWorkDir}
    setResumeId={setResumeId}
    setAutoAccept={setAutoAccept}
    onStart={onStart}
    onStop={onStop}
    onPickFolder={onPickFolder}
    onClose={() => setShowNewProject(false)}
  />
)}
```

- [ ] **Step 6: Verify**

Run app. Confirm: large "NEW PROJECT" button in rail, clicking opens centered modal, filling form and clicking "Start Run" closes modal and starts run. History cards expand with Resume/new-goal options.

- [ ] **Step 7: Commit**

```bash
git add app/src/console/NewProjectModal.jsx app/src/console/NewProjectModal.css app/src/console/ProjectsRail.jsx app/src/console/ProjectsRail.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): B1 new project modal, history card two-mode expansion"
```

---

## Phase C: Tab Interactivity

Files touched in this phase:
- Create: `app/src/console/ChatsModule.jsx`
- Create: `app/src/console/ChatsModule.css`
- Create: `app/src/console/FilesModule.jsx`
- Create: `app/src/console/FilesModule.css`
- Modify: `app/src/console/MemoryModule.jsx`
- Modify: `app/src/console/MemoryModule.css`
- Modify: `app/src/console/BotsModule.jsx`
- Modify: `app/src/console/BotsModule.css`
- Modify: `app/src/console/ConsoleShell.jsx`
- Modify: `app/main.js` (new IPC handlers: shell:open, memory:list/read/delete)
- Modify: `app/preload.js` (expose window.aal.shell, window.aal.memory)

---

### Task C1: Add IPC handlers for shell open and memory CRUD

**Context:** `shell` is already imported in `main.js:1`. We need three new IPC surfaces: `shell:open-path` (open file in OS default app), `shell:show-in-folder` (reveal file in Explorer), and `memory:list/read/delete` for vault memory files. Add all in `main.js` and expose via `preload.js`.

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`

- [ ] **Step 1: Add IPC handlers to main.js**

Find the `ipcMain.handle('ledger:read', ...)` block and add after it:
```js
  ipcMain.handle('shell:open-path', async (_e, filePath) => {
    const err = await shell.openPath(filePath);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('shell:show-in-folder', (_e, filePath) => {
    shell.showItemInFolder(filePath);
    return { ok: true };
  });

  const VAULT_ROOT = path.join(__dirname, '..', 'vault');

  ipcMain.handle('memory:list', () => {
    function walk(dir, base) {
      let results = [];
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return results; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        const rel = path.join(base, e.name);
        if (e.isDirectory()) {
          results = results.concat(walk(full, rel));
        } else if (e.name.endsWith('.md') || e.name.endsWith('.yml') || e.name.endsWith('.yaml')) {
          results.push({ path: rel, fullPath: full, size: fs.statSync(full).size });
        }
      }
      return results;
    }
    return walk(VAULT_ROOT, '');
  });

  ipcMain.handle('memory:read', (_e, relPath) => {
    const full = path.join(VAULT_ROOT, relPath);
    if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
    try {
      return { ok: true, content: fs.readFileSync(full, 'utf8') };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('memory:delete', (_e, relPath) => {
    const full = path.join(VAULT_ROOT, relPath);
    if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
    try {
      fs.unlinkSync(full);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
```

- [ ] **Step 2: Expose new IPC in preload.js**

Add two new entries inside the `contextBridge.exposeInMainWorld('aal', { ... })` object:
```js
  shell: {
    openPath:     (p) => ipcRenderer.invoke('shell:open-path', p),
    showInFolder: (p) => ipcRenderer.invoke('shell:show-in-folder', p),
  },
  memory: {
    list:   ()        => ipcRenderer.invoke('memory:list'),
    read:   (relPath) => ipcRenderer.invoke('memory:read', relPath),
    delete: (relPath) => ipcRenderer.invoke('memory:delete', relPath),
  },
```

- [ ] **Step 3: Also expose clipboard write for copy-path**

Add to the `aal` object in preload.js:
```js
  clipboard: {
    writeText: (text) => ipcRenderer.invoke('clipboard:write', text),
  },
```

Add to main.js handlers:
```js
  const { clipboard } = require('electron');
  ipcMain.handle('clipboard:write', (_e, text) => {
    clipboard.writeText(text);
    return { ok: true };
  });
```

- [ ] **Step 4: Commit**

```bash
git add app/main.js app/preload.js
git commit -m "feat(app): C1 add shell open, memory CRUD, clipboard IPC handlers"
```

---

### Task C2: ChatsModule -- clickable + deletable conversation log

**Context:** The Chats tab currently shows a read-only 20-line tail of the live run via generic ListModule. Replace with a dedicated ChatsModule that persists each run's conversation to localStorage (keyed by run ID) and lets you click to expand the full log and delete entries.

**Files:**
- Create: `app/src/console/ChatsModule.jsx`
- Create: `app/src/console/ChatsModule.css`
- Modify: `app/src/console/ConsoleShell.jsx` (persist logs on run done, pass to ChatsModule)
- Modify: `app/src/App.jsx` (pass runId)

- [ ] **Step 1: Add run log persistence in App.jsx**

In `app/src/App.jsx`, inside the `window.aal.onDone` callback (around line 68), after `setRunning(false)`:
```js
// Persist run logs to localStorage keyed by timestamp+slug
setLogs(prev => {
  const key = 'aal.chatLog.' + projectSlug.trim() + '.' + Date.now();
  const entry = { slug: projectSlug.trim(), timestamp: new Date().toISOString(), lines: prev };
  try {
    // Keep last 10 runs in chat history
    const existing = JSON.parse(localStorage.getItem('aal.chatLogs') || '[]');
    const next = [{ key, ...entry }, ...existing].slice(0, 10);
    localStorage.setItem('aal.chatLogs', JSON.stringify(next));
    next.forEach(r => localStorage.setItem(r.key, JSON.stringify(r.lines)));
  } catch {}
  return prev;
});
```

Also read chatLogs in App.jsx state:
```js
const [chatLogs, setChatLogs] = useState(() => {
  try { return JSON.parse(localStorage.getItem('aal.chatLogs') || '[]'); } catch { return []; }
});
```

Pass `chatLogs` and `logs` (live) down through `ConsoleShell`.

- [ ] **Step 2: Add chatLogs prop to ConsoleShell**

In `ConsoleShell.jsx`, add `chatLogs` to the destructured props and pass to ChatsModule.

- [ ] **Step 3: Create ChatsModule.jsx**

```jsx
import React, { useState } from 'react';
import './ChatsModule.css';

const LOG_COLORS = { stderr: '#FF6060', stdout: '#B9B9CC', user: '#00D4FF' };

function RunEntry({ entry, onDelete }) {
  const [open, setOpen] = useState(false);
  const lines = entry.lines || [];
  return (
    <div className="oc-chats-entry">
      <div className="oc-chats-entry-head" onClick={() => setOpen(o => !o)}>
        <span className="oc-chats-slug">{entry.slug}</span>
        <span className="oc-chats-ts">{new Date(entry.timestamp).toLocaleString()}</span>
        <button
          className="oc-chats-delete"
          title="Delete"
          onClick={e => { e.stopPropagation(); onDelete(entry.key); }}
        >x</button>
        <span className="oc-chats-chevron">{open ? '-' : '+'}</span>
      </div>
      {open && (
        <div className="oc-chats-log">
          {lines.map((l, i) => (
            <div key={i} className="oc-chats-line" style={{ color: LOG_COLORS[l.stream] || '#B9B9CC' }}>
              {l.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ChatsModule({ chatLogs = [], logs = [] }) {
  const [entries, setEntries] = useState(chatLogs);

  function handleDelete(key) {
    setEntries(prev => {
      const next = prev.filter(e => e.key !== key);
      localStorage.setItem('aal.chatLogs', JSON.stringify(next));
      localStorage.removeItem(key);
      return next;
    });
  }

  return (
    <div className="oc-chats">
      <div className="oc-chats-hint">AGENT THREADS · saved on run completion</div>
      {logs.length > 0 && (
        <div className="oc-chats-live">
          <div className="oc-chats-live-label">LIVE</div>
          {logs.slice(-20).map((l, i) => (
            <div key={i} className="oc-chats-line" style={{ color: LOG_COLORS[l.stream] || '#B9B9CC' }}>
              {l.text}
            </div>
          ))}
        </div>
      )}
      {entries.length === 0 && logs.length === 0 && (
        <div className="oc-chats-empty">No run history yet. Completed runs appear here.</div>
      )}
      {entries.map(entry => (
        <RunEntry key={entry.key} entry={entry} onDelete={handleDelete} />
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Create ChatsModule.css**

```css
.oc-chats {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 14px;
  gap: 8px;
  font-family: var(--oc-font-mono);
}

.oc-chats-hint {
  font-size: 9px;
  letter-spacing: 1.5px;
  color: var(--oc-label);
  padding-bottom: 8px;
  border-bottom: 1px solid var(--oc-border);
  margin-bottom: 4px;
}

.oc-chats-empty {
  font-size: 11px;
  color: var(--oc-faint);
  text-align: center;
  margin-top: 40px;
}

.oc-chats-live {
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-border-ctl);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 4px;
}

.oc-chats-live-label {
  font-size: 8px;
  letter-spacing: 2px;
  color: var(--oc-build);
  margin-bottom: 6px;
}

.oc-chats-line {
  font-size: 10px;
  line-height: 1.65;
  word-break: break-word;
}

.oc-chats-entry {
  border: 1px solid var(--oc-border-card);
  border-radius: 8px;
  background: var(--oc-bg-card);
  overflow: hidden;
}

.oc-chats-entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
}

.oc-chats-entry-head:hover { background: var(--oc-bg-active); }

.oc-chats-slug {
  font-size: 11px;
  color: var(--oc-text);
  flex: 1;
}

.oc-chats-ts {
  font-size: 9px;
  color: var(--oc-muted);
}

.oc-chats-delete {
  background: none;
  border: 1px solid var(--oc-border-ctl);
  border-radius: 4px;
  color: var(--oc-muted);
  font-size: 11px;
  padding: 1px 6px;
  cursor: pointer;
}

.oc-chats-delete:hover { color: var(--oc-error); border-color: var(--oc-error); }

.oc-chats-chevron {
  font-size: 14px;
  color: var(--oc-muted);
  width: 16px;
  text-align: center;
}

.oc-chats-log {
  padding: 10px 12px;
  border-top: 1px solid var(--oc-border);
  max-height: 400px;
  overflow-y: auto;
  background: #060709;
}
```

- [ ] **Step 5: Wire ChatsModule into ConsoleShell.jsx**

```jsx
// Add import:
import ChatsModule from './ChatsModule.jsx';

// Replace the chats branch in the module switcher:
// Before:
) : module === 'chats' ? (
  <ListModule
    hint={CHATS_HINT}
    rows={...}
  />
// After:
) : module === 'chats' ? (
  <ChatsModule chatLogs={chatLogs} logs={logs} />
```

- [ ] **Step 6: Commit**

```bash
git add app/src/console/ChatsModule.jsx app/src/console/ChatsModule.css app/src/console/ConsoleShell.jsx app/src/App.jsx
git commit -m "feat(app): C2 ChatsModule with persistent run logs, click-to-expand, delete"
```

---

### Task C3: MemoryModule -- search, delete, view entry

**Context:** Current MemoryModule shows static VAULT_ZONES reference data with no actual vault content. Replace with live vault file listing via the new `memory:list/read/delete` IPC. Add search box, delete button per entry, click-to-view opens content in a modal (or calls shell:open-path for an external editor).

**Files:**
- Modify: `app/src/console/MemoryModule.jsx`
- Modify: `app/src/console/MemoryModule.css`

- [ ] **Step 1: Rewrite MemoryModule.jsx**

```jsx
import React, { useState, useEffect } from 'react';
import './MemoryModule.css';

const DOT = 'middle dot character';

export default function MemoryModule() {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [viewing, setViewing] = useState(null);
  const [viewContent, setViewContent] = useState('');

  useEffect(() => {
    window.aal.memory.list().then(setEntries).catch(() => setEntries([]));
  }, []);

  async function handleView(entry) {
    const result = await window.aal.memory.read(entry.path);
    if (result.ok) {
      setViewing(entry);
      setViewContent(result.content);
    } else {
      window.aal.shell.openPath(entry.fullPath);
    }
  }

  async function handleDelete(entry) {
    const result = await window.aal.memory.delete(entry.path);
    if (result.ok) {
      setEntries(prev => prev.filter(e => e.path !== entry.path));
    }
  }

  const filtered = entries.filter(e =>
    !query || e.path.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="oc-mem">
      <div className="oc-mem-hint">VAULT MEMORY - ACL-ENFORCED WRITE SCOPES - vault-acl.js</div>
      <input
        className="oc-mem-search"
        placeholder="Search vault paths..."
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      {filtered.length === 0 && (
        <div className="oc-mem-empty">
          {query ? 'No entries match "' + query + '"' : 'Vault is empty or not found'}
        </div>
      )}
      <div className="oc-mem-list">
        {filtered.map(entry => (
          <div key={entry.path} className="oc-mem-row">
            <span className="oc-mem-path" onClick={() => handleView(entry)} title="Click to view">
              {entry.path}
            </span>
            <span className="oc-mem-size">{(entry.size / 1024).toFixed(1)}k</span>
            <button className="oc-mem-btn-view" onClick={() => handleView(entry)}>View</button>
            <button className="oc-mem-btn-del" onClick={() => handleDelete(entry)}>x</button>
          </div>
        ))}
      </div>
      {viewing && (
        <div className="oc-mem-viewer-overlay" onClick={e => e.target === e.currentTarget && setViewing(null)}>
          <div className="oc-mem-viewer">
            <div className="oc-mem-viewer-head">
              <span className="oc-mem-viewer-path">{viewing.path}</span>
              <button className="oc-mem-viewer-close" onClick={() => setViewing(null)}>x</button>
            </div>
            <pre className="oc-mem-viewer-body">{viewContent}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Rewrite MemoryModule.css**

```css
.oc-mem {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 14px;
  font-family: var(--oc-font-mono);
  gap: 10px;
}

.oc-mem-hint {
  font-size: 9px;
  letter-spacing: 1.5px;
  color: var(--oc-label);
  padding-bottom: 8px;
  border-bottom: 1px solid var(--oc-border);
}

.oc-mem-search {
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-border-ctl);
  border-radius: 7px;
  padding: 7px 10px;
  color: var(--oc-text);
  font-size: 11px;
  font-family: var(--oc-font-mono);
  outline: none;
}

.oc-mem-search:focus { border-color: var(--oc-input); }

.oc-mem-empty {
  font-size: 11px;
  color: var(--oc-faint);
  text-align: center;
  margin-top: 30px;
}

.oc-mem-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.oc-mem-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--oc-bg-card);
  border: 1px solid var(--oc-border-card);
}

.oc-mem-row:hover { border-color: var(--oc-border-ctl); }

.oc-mem-path {
  flex: 1;
  font-size: 10px;
  color: var(--oc-text-2);
  cursor: pointer;
  word-break: break-all;
}

.oc-mem-path:hover { color: var(--oc-input); }

.oc-mem-size {
  font-size: 9px;
  color: var(--oc-faint);
  white-space: nowrap;
}

.oc-mem-btn-view {
  font-size: 9px;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--oc-bg-active);
  border: 1px solid var(--oc-border-ctl);
  color: var(--oc-text-2);
  cursor: pointer;
}

.oc-mem-btn-del {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 4px;
  background: none;
  border: 1px solid var(--oc-border-ctl);
  color: var(--oc-muted);
  cursor: pointer;
}

.oc-mem-btn-del:hover { color: var(--oc-error); border-color: var(--oc-error); }

/* Viewer modal */
.oc-mem-viewer-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1001;
}

.oc-mem-viewer {
  background: var(--oc-bg-card);
  border: 1px solid var(--oc-border-card2);
  border-radius: 12px;
  width: 700px;
  max-width: 90vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.oc-mem-viewer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--oc-border);
}

.oc-mem-viewer-path {
  font-size: 11px;
  color: var(--oc-text-2);
  word-break: break-all;
}

.oc-mem-viewer-close {
  background: none;
  border: none;
  color: var(--oc-muted);
  font-size: 18px;
  cursor: pointer;
  padding: 0 4px;
}

.oc-mem-viewer-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--oc-text-2);
  white-space: pre-wrap;
  word-break: break-word;
}
```

- [ ] **Step 3: Commit**

```bash
git add app/src/console/MemoryModule.jsx app/src/console/MemoryModule.css
git commit -m "feat(app): C3 MemoryModule live vault listing, search, delete, view"
```

---

### Task C4: FilesModule -- double-click open + copy path

**Context:** The Files tab uses generic ListModule with no interaction. Replace with FilesModule that calls `shell.openPath` / `shell.showInFolder` on double-click and copies path to clipboard.

**Files:**
- Create: `app/src/console/FilesModule.jsx`
- Create: `app/src/console/FilesModule.css`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1: Create FilesModule.jsx**

```jsx
import React, { useState } from 'react';
import { fileRowsFromTree } from '../viewmodel/console.js';
import './FilesModule.css';

const FILES_HINT = 'WORK DIRECTORY - chokidar live tree - double-click to open';

export default function FilesModule({ treeEntries, treeReady, workDir }) {
  const [copied, setCopied] = useState(null);

  const rows = treeReady
    ? fileRowsFromTree(treeEntries)
    : [{ label: workDir ? 'Indexing work directory...' : 'Pick a work directory to see the live tree', meta: '', color: '#6B6B8A', type: null }];

  async function handleDoubleClick(row) {
    if (!row.fullPath) return;
    if (row.type === 'dir') {
      window.aal.shell.showInFolder(row.fullPath);
    } else {
      window.aal.shell.openPath(row.fullPath);
    }
  }

  async function handleCopy(e, row) {
    e.stopPropagation();
    if (!row.fullPath) return;
    await window.aal.clipboard.writeText(row.fullPath);
    setCopied(row.fullPath);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="oc-files">
      <div className="oc-files-hint">{FILES_HINT}</div>
      <div className="oc-files-list">
        {rows.map((r, i) => (
          <div
            key={`${r.label}-${i}`}
            className="oc-files-row"
            onDoubleClick={() => handleDoubleClick(r)}
            title="Double-click to open"
          >
            <span className="oc-files-dot" style={{ background: r.color }} />
            <span className="oc-files-label">{r.label}</span>
            <span className="oc-files-meta">{r.meta}</span>
            {r.fullPath && (
              <button
                className={'oc-files-copy' + (copied === r.fullPath ? ' copied' : '')}
                onClick={e => handleCopy(e, r)}
                title="Copy path"
              >
                {copied === r.fullPath ? 'OK' : 'Copy'}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Note:** `fileRowsFromTree` in `viewmodel/console.js` currently returns `{ label, meta, color }`. It needs a `fullPath` property for double-click. Read `viewmodel/console.js` and add `fullPath: entry.path` to each row in the `fileRowsFromTree` function.

- [ ] **Step 2: Check and update fileRowsFromTree in viewmodel/console.js**

Open `app/src/viewmodel/console.js`. Find `fileRowsFromTree`. If it doesn't include `fullPath`, add it:
```js
// Before (typical):
export function fileRowsFromTree(entries) {
  return entries.map(e => ({ label: e.path, meta: e.type, color: e.type === 'dir' ? ... }));
}
// After -- add fullPath:
export function fileRowsFromTree(entries) {
  return entries.map(e => ({
    label: e.path,
    meta: e.type,
    color: e.type === 'dir' ? '#FFB300' : '#6B6B8A',
    type: e.type,
    fullPath: e.path,
  }));
}
```

- [ ] **Step 3: Create FilesModule.css**

```css
.oc-files {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-family: var(--oc-font-mono);
}

.oc-files-hint {
  font-size: 9px;
  letter-spacing: 1.5px;
  color: var(--oc-label);
  padding: 14px 14px 8px;
  border-bottom: 1px solid var(--oc-border);
  flex-shrink: 0;
}

.oc-files-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 0;
}

.oc-files-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  cursor: default;
  border-radius: 4px;
  margin: 0 4px;
}

.oc-files-row:hover { background: var(--oc-bg-active); }

.oc-files-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.oc-files-label {
  flex: 1;
  font-size: 11px;
  color: var(--oc-text-2);
  word-break: break-all;
}

.oc-files-meta {
  font-size: 9px;
  color: var(--oc-faint);
}

.oc-files-copy {
  font-size: 8px;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--oc-bg-active);
  border: 1px solid var(--oc-border-ctl);
  color: var(--oc-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.1s;
}

.oc-files-row:hover .oc-files-copy { opacity: 1; }
.oc-files-copy.copied { color: var(--oc-build); border-color: var(--oc-build); }
```

- [ ] **Step 4: Wire FilesModule into ConsoleShell.jsx**

```jsx
// Add import:
import FilesModule from './FilesModule.jsx';

// Replace files branch in module switcher:
) : module === 'files' ? (
  <FilesModule treeEntries={treeEntries} treeReady={treeReady} workDir={workDir} />
```

- [ ] **Step 5: Commit**

```bash
git add app/src/console/FilesModule.jsx app/src/console/FilesModule.css app/src/console/ConsoleShell.jsx app/src/viewmodel/console.js
git commit -m "feat(app): C4 FilesModule double-click open, copy path"
```

---

### Task C5: BotsModule -- select to expand detail panel

**Context:** Current BotsModule shows a 3-card grid with no interaction. Add selection state: clicking a card expands a detail panel below the grid with full usage breakdown.

**Files:**
- Modify: `app/src/console/BotsModule.jsx`
- Modify: `app/src/console/BotsModule.css`

- [ ] **Step 1: Rewrite BotsModule.jsx**

```jsx
import React, { useState } from 'react';
import { BOT_CARDS } from './consoleData.js';
import { botCards, costStats } from '../viewmodel/console.js';
import './BotsModule.css';

const DOT = '-';

export default function BotsModule({ idx, running, entries = [] }) {
  const [selectedLane, setSelectedLane] = useState(null);
  const { laneTotals } = costStats(entries);
  const cards = botCards(BOT_CARDS, idx, running, laneTotals);
  const selected = selectedLane ? cards.find(c => c.lane === selectedLane) : null;

  return (
    <div className="oc-bots">
      <div className="oc-bots-hint">MULTI-PROVIDER FEDERATION {DOT} ADR-001 {DOT} ONE LANE, ONE PROVIDER</div>
      <div className="oc-bots-grid">
        {cards.map(b => (
          <div
            className={'oc-bots-card' + (selectedLane === b.lane ? ' is-selected' : '')}
            key={b.lane}
            style={{ borderColor: selectedLane === b.lane ? b.color : b.border }}
            onClick={() => setSelectedLane(prev => prev === b.lane ? null : b.lane)}
          >
            <div className="oc-bots-card-top">
              <span className="oc-bots-lane" style={{ color: b.color }}>{b.lane}</span>
              <span
                className="oc-bots-pill"
                style={{ background: b.pillBg, color: b.color, border: '1px solid ' + b.border }}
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

      {selected && (
        <div className="oc-bots-detail" style={{ borderColor: selected.border }}>
          <div className="oc-bots-detail-head" style={{ color: selected.color }}>
            {selected.lane} {DOT} DETAIL
          </div>
          <div className="oc-bots-detail-grid">
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Provider</span>
              <span className="oc-bots-detail-val">{selected.name}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Model</span>
              <span className="oc-bots-detail-val">{selected.model}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Status</span>
              <span className="oc-bots-detail-val" style={{ color: selected.color }}>{selected.status}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Input rate / MTok</span>
              <span className="oc-bots-detail-val">{selected.rin}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Output rate / MTok</span>
              <span className="oc-bots-detail-val">{selected.rout}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Run cost</span>
              <span className="oc-bots-detail-val" style={{ color: selected.color }}>{selected.cost}</span>
            </div>
          </div>
          {entries.length === 0 && (
            <div className="oc-bots-detail-empty">No ledger data yet. Cost detail populates after first invocation.</div>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Add detail panel styles to BotsModule.css**

Append to `app/src/console/BotsModule.css`:
```css
.oc-bots-card {
  cursor: pointer;
  transition: border-color 0.15s;
}

.oc-bots-card.is-selected {
  box-shadow: 0 0 0 1px currentColor;
}

.oc-bots-detail {
  margin: 12px 14px 0;
  border: 1px solid;
  border-radius: 10px;
  padding: 14px;
  background: var(--oc-bg-card);
  font-family: var(--oc-font-mono);
}

.oc-bots-detail-head {
  font-size: 9px;
  letter-spacing: 2px;
  margin-bottom: 12px;
}

.oc-bots-detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.oc-bots-detail-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.oc-bots-detail-label {
  font-size: 8px;
  letter-spacing: 1px;
  color: var(--oc-label);
}

.oc-bots-detail-val {
  font-size: 12px;
  color: var(--oc-text-2);
}

.oc-bots-detail-empty {
  font-size: 10px;
  color: var(--oc-faint);
  margin-top: 10px;
}
```

- [ ] **Step 3: Commit**

```bash
git add app/src/console/BotsModule.jsx app/src/console/BotsModule.css
git commit -m "feat(app): C5 BotsModule card selection, detail panel expansion"
```

---

## Phase D: Costs Tab -- Cap Editing and Wallet Top-Up

Files touched in this phase:
- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/CostsModule.css`
- Modify: `app/src/console/ConsoleShell.jsx` (pass onCapChange to CostsModule)
- Modify: `app/src/App.jsx` (pass setCapUsd down)
- Modify: `app/preload.js` (expose wallet:topup)
- Modify: `app/main.js` (wallet:topup IPC handler)

---

### Task D1: Inline cap editing in CostsModule

**Context:** Cost cap is currently display-only in CostsModule. Add an inline editable field that calls back to App to update `capUsd`.

**Files:**
- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1: Pass onCapChange through ConsoleShell to CostsModule**

In `ConsoleShell.jsx`, update props destructuring to include `setCapUsd` (already there) and pass it to CostsModule:
```jsx
) : module === 'costs' ? (
  <CostsModule capUsd={capUsd} entries={ledgerEntries} onCapChange={setCapUsd} />
```

- [ ] **Step 2: Add cap editing to CostsModule.jsx**

In `app/src/console/CostsModule.jsx`, add:
- useState for edit mode and draft value
- Click on the CAP value to enter edit mode
- On blur or Enter, call `onCapChange` with the new value

Find the stats section and replace the CAP display:
```jsx
// Add near top of CostsModule:
const [editingCap, setEditingCap] = React.useState(false);
const [capDraft, setCapDraft] = React.useState(capUsd);

function commitCap() {
  const n = parseFloat(capDraft);
  if (!isNaN(n) && n > 0) onCapChange(String(n.toFixed(2)));
  setEditingCap(false);
}

// Replace the CAP stat div:
<div className="oc-costs-stat">
  <div className="oc-costs-label">CAP</div>
  {editingCap ? (
    <input
      className="oc-costs-cap-input"
      value={capDraft}
      autoFocus
      onChange={e => setCapDraft(e.target.value)}
      onBlur={commitCap}
      onKeyDown={e => { if (e.key === 'Enter') commitCap(); if (e.key === 'Escape') setEditingCap(false); }}
    />
  ) : (
    <div
      className="oc-costs-stat-val oc-costs-cap-val"
      onClick={() => { setCapDraft(capUsd); setEditingCap(true); }}
      title="Click to edit cap"
    >
      ${capUsd}
    </div>
  )}
</div>
```

- [ ] **Step 3: Add cap input styles to CostsModule.css**

```css
.oc-costs-cap-val {
  cursor: pointer;
  border-bottom: 1px dashed var(--oc-border-ctl);
}

.oc-costs-cap-val:hover { border-color: var(--oc-build); }

.oc-costs-cap-input {
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-build);
  border-radius: 5px;
  padding: 3px 8px;
  color: var(--oc-text);
  font-size: 13px;
  font-family: var(--oc-font-mono);
  width: 80px;
  outline: none;
}
```

- [ ] **Step 4: Commit**

```bash
git add app/src/console/CostsModule.jsx app/src/console/CostsModule.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): D1 CostsModule inline cap editing"
```

---

### Task D2: Wire wallet Top-Up to existing server

**Context:** `server/index.js` has a running Stripe + Auth0 backend. The Top-Up button in CostsModule is disabled. Wire it: use the cached Auth0 JWT (already in `preload.js` via `window.aal.auth.getToken()`) to call the server's `/topup` endpoint, which creates a Stripe checkout session and opens it in the browser.

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`
- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/CostsModule.css`

- [ ] **Step 1: Add wallet:topup IPC handler in main.js**

After the `clipboard:write` handler:
```js
  const WALLET_SERVER_URL = process.env.WALLET_SERVER_URL || 'http://localhost:3000';

  ipcMain.handle('wallet:topup', async (_e, { amountUsd, jwt }) => {
    if (!jwt) return { ok: false, error: 'Not authenticated. Log in via Settings to top up.' };
    try {
      const res = await fetch(WALLET_SERVER_URL + '/topup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt,
        },
        body: JSON.stringify({ amountUsd }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.error || 'Server error ' + res.status };
      if (body.checkoutUrl) {
        shell.openExternal(body.checkoutUrl);
        return { ok: true, checkoutUrl: body.checkoutUrl };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
```

- [ ] **Step 2: Expose wallet:topup in preload.js**

Add to the `aal` object:
```js
  wallet: {
    topup: (amountUsd) => {
      const jwt = cachedAuth0Token;
      return ipcRenderer.invoke('wallet:topup', { amountUsd, jwt });
    },
    balance: () => ipcRenderer.invoke('ledger:read'),
  },
```

- [ ] **Step 3: Enable and wire Top-Up button in CostsModule.jsx**

Replace the disabled Top-Up button:
```jsx
// Add state near top:
const [topping, setTopping] = React.useState(false);
const [topupStatus, setTopupStatus] = React.useState(null);

async function handleTopUp() {
  setTopping(true);
  setTopupStatus(null);
  const result = await window.aal.wallet.topup(5);
  setTopping(false);
  if (result.ok) {
    setTopupStatus({ ok: true, msg: result.checkoutUrl ? 'Stripe checkout opened in browser.' : 'Top-up initiated.' });
  } else {
    setTopupStatus({ ok: false, msg: result.error || 'Top-up failed.' });
  }
}

// Replace disabled button:
<button
  type="button"
  className="oc-costs-topup"
  onClick={handleTopUp}
  disabled={topping}
>
  {topping ? '...' : 'Top-Up'}
</button>
{topupStatus && (
  <div className={'oc-costs-topup-status' + (topupStatus.ok ? ' ok' : ' fail')}>
    {topupStatus.msg}
  </div>
)}
```

- [ ] **Step 4: Add Top-Up status styles to CostsModule.css**

```css
.oc-costs-topup {
  cursor: pointer;
}

.oc-costs-topup:disabled { opacity: 0.5; cursor: not-allowed; }

.oc-costs-topup-status {
  font-size: 10px;
  margin-top: 4px;
  text-align: center;
}

.oc-costs-topup-status.ok { color: var(--oc-build); }
.oc-costs-topup-status.fail { color: var(--oc-error); }
```

- [ ] **Step 5: Verify**

Start the wallet server locally (`node server/index.js`) with test env vars. Open Costs tab. Click Top-Up. Confirm Stripe checkout URL opens in browser.

- [ ] **Step 6: Commit**

```bash
git add app/main.js app/preload.js app/src/console/CostsModule.jsx app/src/console/CostsModule.css
git commit -m "feat(app): D2 wire wallet Top-Up to Stripe server via Auth0 JWT"
```

---

## Self-Review

**Spec coverage check:**

| Decision | Task | Covered |
|----------|------|---------|
| Inspector invert: log dominant | A3 | yes |
| Remove all transport controls | A1 | yes |
| Light mode CSS | A2 | yes |
| Chats: click to view + delete | C2 | yes |
| Memory: search + delete + view | C3 | yes |
| Files: double-click open + copy path | C4 | yes |
| Costs: set cap inline | D1 | yes |
| Costs: Top-Up wired to Stripe | D2 | yes |
| Bots: select to expand detail | C5 | yes |
| Title OURO -> OUROBORES | A1 | yes |
| Add project: large button + modal | B1 | yes |
| History cards: Resume / new goal | B1 | yes |

**Placeholder scan:** No TBD, no "implement later", no vague steps found.

**Type consistency:** `onCapChange` introduced in D1 is consistent -- `setCapUsd` from App passed as `onCapChange` prop. `chatLogs` prop added to ConsoleShell in C2 is threaded from App. `window.aal.memory`, `window.aal.shell`, `window.aal.clipboard`, `window.aal.wallet` are all added in C1 / D2 before their consumers (C3, C4, D2) use them.

**One gap found:** Task C2 tells you to pass `chatLogs` from App.jsx to ConsoleShell but does not show the exact prop threading in ConsoleShell's function signature. Add `chatLogs = []` to ConsoleShell's destructured props list alongside the existing props.
