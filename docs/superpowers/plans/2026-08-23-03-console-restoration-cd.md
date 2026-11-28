# Plan 03 -- Console Restoration Phases C+D

**Status: COMPLETE -- all tasks shipped as of 2026-08-25 audit.**

---

**Wave:** 2 (sequential after Plan 01)
**Consumes:**
- Stable `ConsoleShell.jsx` API from Plan 01
- `POST /topup` returning `{ ok, checkoutUrl }` from Plan 02
**Produces:**
- `window.aal.shell.openPath(p)` IPC channel
- `window.aal.shell.showInFolder(p)` IPC channel
- `window.aal.memory.list/read/delete` IPC channels
- `window.aal.clipboard.writeText(t)` IPC channel
- `window.aal.wallet.topup(amountUsd)` IPC channel
- ChatsModule -- persistent run logs, expand, delete
- MemoryModule -- live vault listing, search, view, delete
- FilesModule -- double-click open, copy path
- BotsModule -- card selection, detail panel
- CostsModule -- inline cap editing, real Top-Up button
**Owns exclusively:** `app/main.js`, `app/preload.js`,
  `app/src/console/ChatsModule.jsx`, `app/src/console/ChatsModule.css`,
  `app/src/console/FilesModule.jsx`, `app/src/console/FilesModule.css`,
  `app/src/App.jsx` (chatLogs state), `app/src/console/ConsoleShell.jsx` (new props),
  `app/src/console/MemoryModule.jsx`, `app/src/console/MemoryModule.css`,
  `app/src/console/BotsModule.jsx`, `app/src/console/BotsModule.css`,
  `app/src/console/CostsModule.jsx`, `app/src/console/CostsModule.css`

---

**Goal:** Execute phases C (tab interactivity + IPC) and D (cap editing + wallet top-up) from
`docs/superpowers/plans/2026-07-11-ourobores-console-restoration.md`.

**Architecture:** Phase C adds three IPC surfaces to `app/main.js` (shell open, memory CRUD,
clipboard write) and exposes them in `app/preload.js` before wiring into new tab components.
Phase D adds inline cap editing and connects the Top-Up button to the `/topup` server route
via a new `wallet:topup` IPC handler.

**Tech Stack:** React 18, Electron 31, Node.js `fs`, Stripe (server already running).

**Gate:** `npx jest app/src` passes + `cd app && npm run build` succeeds after each commit.

**Encoding guard:** Never type U+25CF, U+2713, U+2192 as literals in any Write/Edit payload.
Use `String.fromCharCode(0x25CF)` etc. at runtime. The existing `AG` role strings contain
em-dashes -- do not re-paste them; anchor Edit calls before those lines.

---

## Task C1: Add IPC handlers + preload bridge

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`

- [ ] **Step 1:** In `app/main.js`, after the `ipcMain.handle('ledger:read', ...)` block, add:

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
    let out = [];
    let entries;
    try { entries = require('fs').readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const rel = path.join(base, e.name);
      if (e.isDirectory()) {
        out = out.concat(walk(full, rel));
      } else if (/\.(md|yml|yaml)$/.test(e.name)) {
        out.push({ path: rel, fullPath: full, size: require('fs').statSync(full).size });
      }
    }
    return out;
  }
  return walk(VAULT_ROOT, '');
});

ipcMain.handle('memory:read', (_e, relPath) => {
  const full = path.join(VAULT_ROOT, relPath);
  if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
  try { return { ok: true, content: require('fs').readFileSync(full, 'utf8') }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('memory:delete', (_e, relPath) => {
  const full = path.join(VAULT_ROOT, relPath);
  if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
  try { require('fs').unlinkSync(full); return { ok: true }; }
  catch (err) { return { ok: false, error: err.message }; }
});

const { clipboard } = require('electron');
ipcMain.handle('clipboard:write', (_e, text) => {
  clipboard.writeText(text);
  return { ok: true };
});
```

- [ ] **Step 2:** In `app/preload.js`, inside `contextBridge.exposeInMainWorld('aal', { ... })`,
  add these entries alongside the existing ones:

```js
shell: {
  openPath:     (p) => ipcRenderer.invoke('shell:open-path', p),
  showInFolder: (p) => ipcRenderer.invoke('shell:show-in-folder', p),
},
memory: {
  list:   ()    => ipcRenderer.invoke('memory:list'),
  read:   (rel) => ipcRenderer.invoke('memory:read', rel),
  delete: (rel) => ipcRenderer.invoke('memory:delete', rel),
},
clipboard: {
  writeText: (t) => ipcRenderer.invoke('clipboard:write', t),
},
```

- [ ] **Step 3:** Commit.

```bash
git add app/main.js app/preload.js
git commit -m "feat(app): C1 add shell open, memory CRUD, clipboard IPC handlers"
```

---

## Task C2: ChatsModule -- persistent run logs

**Files:**
- Create: `app/src/console/ChatsModule.jsx`
- Create: `app/src/console/ChatsModule.css`
- Modify: `app/src/App.jsx`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1:** In `App.jsx`, add `chatLogs` state after the `treeReady` state:

```js
const [chatLogs, setChatLogs] = React.useState(() => {
  try { return JSON.parse(localStorage.getItem('aal.chatLogs') || '[]'); } catch { return []; }
});
```

Inside the `window.aal.onDone` callback, after `setRunning(false)`, add:

```js
setLogs(prev => {
  const key = 'aal.chatLog.' + projectSlug.trim() + '.' + Date.now();
  const entry = { key, slug: projectSlug.trim(), timestamp: new Date().toISOString(), lines: prev };
  try {
    const existing = JSON.parse(localStorage.getItem('aal.chatLogs') || '[]');
    const next = [entry, ...existing].slice(0, 10);
    localStorage.setItem('aal.chatLogs', JSON.stringify(next));
    setChatLogs(next);
  } catch {}
  return prev;
});
```

Pass `chatLogs={chatLogs}` to `<ConsoleShell>`.

- [ ] **Step 2:** In `ConsoleShell.jsx`, add `chatLogs = []` to destructured props.
  Replace the chats branch in the module switcher:

```jsx
) : module === 'chats' ? (
  <ChatsModule chatLogs={chatLogs} logs={logs} />
```

Add import: `import ChatsModule from './ChatsModule.jsx';`

- [ ] **Step 3:** Create `app/src/console/ChatsModule.jsx`:

```jsx
import React, { useState } from 'react';
import './ChatsModule.css';

const LOG_COLORS = { stderr: '#FF6060', stdout: '#B9B9CC', user: '#00D4FF' };

function RunEntry({ entry, onDelete }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="oc-chats-entry">
      <div className="oc-chats-entry-head" onClick={() => setOpen(o => !o)}>
        <span className="oc-chats-slug">{entry.slug}</span>
        <span className="oc-chats-ts">{new Date(entry.timestamp).toLocaleString()}</span>
        <button className="oc-chats-delete" title="Delete"
          onClick={e => { e.stopPropagation(); onDelete(entry.key); }}>x</button>
        <span className="oc-chats-chevron">{open ? '-' : '+'}</span>
      </div>
      {open && (
        <div className="oc-chats-log">
          {(entry.lines || []).map((l, i) => (
            <div key={i} className="oc-chats-line"
              style={{ color: LOG_COLORS[l.stream] || '#B9B9CC' }}>{l.text}</div>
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
      <div className="oc-chats-hint">AGENT THREADS - saved on run completion</div>
      {logs.length > 0 && (
        <div className="oc-chats-live">
          <div className="oc-chats-live-label">LIVE</div>
          {logs.slice(-20).map((l, i) => (
            <div key={i} className="oc-chats-line"
              style={{ color: LOG_COLORS[l.stream] || '#B9B9CC' }}>{l.text}</div>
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

- [ ] **Step 4:** Create `app/src/console/ChatsModule.css`:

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

.oc-chats-empty { font-size: 11px; color: var(--oc-faint); text-align: center; margin-top: 40px; }

.oc-chats-live {
  background: var(--oc-bg-input);
  border: 1px solid var(--oc-border-ctl);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 4px;
}

.oc-chats-live-label { font-size: 8px; letter-spacing: 2px; color: var(--oc-build); margin-bottom: 6px; }
.oc-chats-line { font-size: 10px; line-height: 1.65; word-break: break-word; }

.oc-chats-entry { border: 1px solid var(--oc-border-card); border-radius: 8px; background: var(--oc-bg-card); overflow: hidden; }

.oc-chats-entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
}
.oc-chats-entry-head:hover { background: var(--oc-bg-active); }

.oc-chats-slug { font-size: 11px; color: var(--oc-text); flex: 1; }
.oc-chats-ts { font-size: 9px; color: var(--oc-muted); }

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

.oc-chats-chevron { font-size: 14px; color: var(--oc-muted); width: 16px; text-align: center; }

.oc-chats-log {
  padding: 10px 12px;
  border-top: 1px solid var(--oc-border);
  max-height: 400px;
  overflow-y: auto;
  background: #060709;
}
```

- [ ] **Step 5:** Commit.

```bash
git add app/src/console/ChatsModule.jsx app/src/console/ChatsModule.css app/src/console/ConsoleShell.jsx app/src/App.jsx
git commit -m "feat(app): C2 ChatsModule with persistent run logs, expand, delete"
```

---

## Task C3: MemoryModule -- live vault listing

**Files:**
- Modify: `app/src/console/MemoryModule.jsx`
- Modify: `app/src/console/MemoryModule.css`

- [ ] **Step 1:** Replace the full content of `MemoryModule.jsx`:

```jsx
import React, { useState, useEffect } from 'react';
import './MemoryModule.css';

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
    if (result.ok) { setViewing(entry); setViewContent(result.content); }
    else window.aal.shell.openPath(entry.fullPath);
  }

  async function handleDelete(entry) {
    const result = await window.aal.memory.delete(entry.path);
    if (result.ok) setEntries(prev => prev.filter(e => e.path !== entry.path));
  }

  const filtered = entries.filter(e => !query || e.path.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="oc-mem">
      <div className="oc-mem-hint">VAULT MEMORY - ACL-ENFORCED WRITE SCOPES</div>
      <input className="oc-mem-search" placeholder="Search vault paths..."
        value={query} onChange={e => setQuery(e.target.value)} />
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
        <div className="oc-mem-viewer-overlay"
          onClick={e => e.target === e.currentTarget && setViewing(null)}>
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

- [ ] **Step 2:** Replace the full content of `MemoryModule.css`:

```css
.oc-mem { flex: 1; display: flex; flex-direction: column; overflow: hidden; padding: 14px; font-family: var(--oc-font-mono); gap: 10px; }
.oc-mem-hint { font-size: 9px; letter-spacing: 1.5px; color: var(--oc-label); padding-bottom: 8px; border-bottom: 1px solid var(--oc-border); }
.oc-mem-search { background: var(--oc-bg-input); border: 1px solid var(--oc-border-ctl); border-radius: 7px; padding: 7px 10px; color: var(--oc-text); font-size: 11px; font-family: var(--oc-font-mono); outline: none; }
.oc-mem-search:focus { border-color: var(--oc-input); }
.oc-mem-empty { font-size: 11px; color: var(--oc-faint); text-align: center; margin-top: 30px; }
.oc-mem-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.oc-mem-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px; background: var(--oc-bg-card); border: 1px solid var(--oc-border-card); }
.oc-mem-row:hover { border-color: var(--oc-border-ctl); }
.oc-mem-path { flex: 1; font-size: 10px; color: var(--oc-text-2); cursor: pointer; word-break: break-all; }
.oc-mem-path:hover { color: var(--oc-input); }
.oc-mem-size { font-size: 9px; color: var(--oc-faint); white-space: nowrap; }
.oc-mem-btn-view { font-size: 9px; padding: 2px 8px; border-radius: 4px; background: var(--oc-bg-active); border: 1px solid var(--oc-border-ctl); color: var(--oc-text-2); cursor: pointer; }
.oc-mem-btn-del { font-size: 11px; padding: 1px 7px; border-radius: 4px; background: none; border: 1px solid var(--oc-border-ctl); color: var(--oc-muted); cursor: pointer; }
.oc-mem-btn-del:hover { color: var(--oc-error); border-color: var(--oc-error); }
.oc-mem-viewer-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.75); display: flex; align-items: center; justify-content: center; z-index: 1001; }
.oc-mem-viewer { background: var(--oc-bg-card); border: 1px solid var(--oc-border-card2); border-radius: 12px; width: 700px; max-width: 90vw; max-height: 80vh; display: flex; flex-direction: column; }
.oc-mem-viewer-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--oc-border); }
.oc-mem-viewer-path { font-size: 11px; color: var(--oc-text-2); word-break: break-all; }
.oc-mem-viewer-close { background: none; border: none; color: var(--oc-muted); font-size: 18px; cursor: pointer; padding: 0 4px; }
.oc-mem-viewer-body { flex: 1; overflow-y: auto; padding: 16px 18px; font-size: 11px; line-height: 1.6; color: var(--oc-text-2); white-space: pre-wrap; word-break: break-word; }
```

- [ ] **Step 3:** Commit.

```bash
git add app/src/console/MemoryModule.jsx app/src/console/MemoryModule.css
git commit -m "feat(app): C3 MemoryModule live vault listing, search, delete, view"
```

---

## Task C4: FilesModule -- double-click open, copy path

**Files:**
- Create: `app/src/console/FilesModule.jsx`
- Create: `app/src/console/FilesModule.css`
- Modify: `app/src/viewmodel/console.js` (add `fullPath` to `fileRowsFromTree` output)
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1:** In `app/src/viewmodel/console.js`, find `fileRowsFromTree`. If the return
  shape lacks `fullPath` and `type`, add them:

```js
export function fileRowsFromTree(entries) {
  return entries.map(e => ({
    label: e.path,
    meta: e.type,
    color: e.type === 'dir' ? '#FFB300' : (e.path.endsWith('.md') ? '#00D4FF' : '#39B549'),
    type: e.type,
    fullPath: e.path,
  }));
}
```

- [ ] **Step 2:** Create `app/src/console/FilesModule.jsx`:

```jsx
import React, { useState } from 'react';
import { fileRowsFromTree } from '../viewmodel/console.js';
import './FilesModule.css';

export default function FilesModule({ treeEntries, treeReady, workDir }) {
  const [copied, setCopied] = useState(null);

  const rows = treeReady
    ? fileRowsFromTree(treeEntries)
    : [{ label: workDir ? 'Indexing work directory...' : 'Pick a work directory to see the live tree', meta: '', color: '#6B6B8A', type: null, fullPath: null }];

  function handleDoubleClick(row) {
    if (!row.fullPath) return;
    if (row.type === 'dir') window.aal.shell.showInFolder(row.fullPath);
    else window.aal.shell.openPath(row.fullPath);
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
      <div className="oc-files-hint">WORK DIRECTORY - chokidar live tree - double-click to open</div>
      <div className="oc-files-list">
        {rows.map((r, i) => (
          <div key={r.label + i} className="oc-files-row" onDoubleClick={() => handleDoubleClick(r)}>
            <span className="oc-files-dot" style={{ background: r.color }} />
            <span className="oc-files-label">{r.label}</span>
            <span className="oc-files-meta">{r.meta}</span>
            {r.fullPath && (
              <button className={'oc-files-copy' + (copied === r.fullPath ? ' copied' : '')}
                onClick={e => handleCopy(e, r)}>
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

- [ ] **Step 3:** Create `app/src/console/FilesModule.css`:

```css
.oc-files { flex: 1; display: flex; flex-direction: column; overflow: hidden; font-family: var(--oc-font-mono); }
.oc-files-hint { font-size: 9px; letter-spacing: 1.5px; color: var(--oc-label); padding: 14px 14px 8px; border-bottom: 1px solid var(--oc-border); flex-shrink: 0; }
.oc-files-list { flex: 1; overflow-y: auto; padding: 6px 0; }
.oc-files-row { display: flex; align-items: center; gap: 8px; padding: 5px 14px; cursor: default; border-radius: 4px; margin: 0 4px; }
.oc-files-row:hover { background: var(--oc-bg-active); }
.oc-files-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.oc-files-label { flex: 1; font-size: 11px; color: var(--oc-text-2); word-break: break-all; }
.oc-files-meta { font-size: 9px; color: var(--oc-faint); }
.oc-files-copy { font-size: 8px; padding: 2px 7px; border-radius: 4px; background: var(--oc-bg-active); border: 1px solid var(--oc-border-ctl); color: var(--oc-muted); cursor: pointer; opacity: 0; transition: opacity 0.1s; }
.oc-files-row:hover .oc-files-copy { opacity: 1; }
.oc-files-copy.copied { color: var(--oc-build); border-color: var(--oc-build); }
```

- [ ] **Step 4:** In `ConsoleShell.jsx`, replace the files branch:

```jsx
import FilesModule from './FilesModule.jsx';
// ...
) : module === 'files' ? (
  <FilesModule treeEntries={treeEntries} treeReady={treeReady} workDir={workDir} />
```

- [ ] **Step 5:** Add a test for `fileRowsFromTree` in `app/src/viewmodel/console.test.js`
  to confirm `fullPath` is present on each row. Run `npx jest app/src` -- pass.

- [ ] **Step 6:** Commit.

```bash
git add app/src/console/FilesModule.jsx app/src/console/FilesModule.css app/src/console/ConsoleShell.jsx app/src/viewmodel/console.js app/src/viewmodel/console.test.js
git commit -m "feat(app): C4 FilesModule double-click open, copy path"
```

---

## Task C5: BotsModule -- card selection + detail panel

**Files:**
- Modify: `app/src/console/BotsModule.jsx`
- Modify: `app/src/console/BotsModule.css`

- [ ] **Step 1:** Add `useState` to the BotsModule import. Wrap the card grid with selection
  state so clicking a card toggles a detail panel below the grid. The card uses
  `onClick={() => setSelectedLane(prev => prev === b.lane ? null : b.lane)}`.

- [ ] **Step 2:** The detail panel renders when `selectedLane` is set. It shows provider name,
  model, status, input rate, output rate, and run cost in a 2-column grid. All values come
  from the already-derived `cards` array -- no new data source.

- [ ] **Step 3:** In `BotsModule.css`, append:

```css
.oc-bots-card { cursor: pointer; transition: border-color 0.15s; }
.oc-bots-card.is-selected { box-shadow: 0 0 0 1px currentColor; }
.oc-bots-detail { margin: 12px 14px 0; border: 1px solid; border-radius: 10px; padding: 14px; background: var(--oc-bg-card); font-family: var(--oc-font-mono); }
.oc-bots-detail-head { font-size: 9px; letter-spacing: 2px; margin-bottom: 12px; }
.oc-bots-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.oc-bots-detail-item { display: flex; flex-direction: column; gap: 3px; }
.oc-bots-detail-label { font-size: 8px; letter-spacing: 1px; color: var(--oc-label); }
.oc-bots-detail-val { font-size: 12px; color: var(--oc-text-2); }
.oc-bots-detail-empty { font-size: 10px; color: var(--oc-faint); margin-top: 10px; }
```

- [ ] **Step 4:** Commit.

```bash
git add app/src/console/BotsModule.jsx app/src/console/BotsModule.css
git commit -m "feat(app): C5 BotsModule card selection, detail panel expansion"
```

---

## Task D1: Inline cap editing in CostsModule

**Files:**
- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/CostsModule.css`
- Modify: `app/src/console/ConsoleShell.jsx`

- [ ] **Step 1:** In `ConsoleShell.jsx`, update the costs branch to pass `onCapChange`:

```jsx
) : module === 'costs' ? (
  <CostsModule capUsd={capUsd} entries={ledgerEntries} onCapChange={setCapUsd} />
```

- [ ] **Step 2:** In `CostsModule.jsx`, add editing state near the top of the component:

```jsx
const [editingCap, setEditingCap] = React.useState(false);
const [capDraft, setCapDraft] = React.useState(capUsd);

function commitCap() {
  const n = parseFloat(capDraft);
  if (!isNaN(n) && n > 0) onCapChange(String(n.toFixed(2)));
  setEditingCap(false);
}
```

Replace the CAP stat display with the toggle between input and display:

```jsx
<div className="oc-costs-stat">
  <div className="oc-costs-label">CAP</div>
  {editingCap ? (
    <input className="oc-costs-cap-input" value={capDraft} autoFocus
      onChange={e => setCapDraft(e.target.value)}
      onBlur={commitCap}
      onKeyDown={e => { if (e.key === 'Enter') commitCap(); if (e.key === 'Escape') setEditingCap(false); }} />
  ) : (
    <div className="oc-costs-stat-val oc-costs-cap-val"
      onClick={() => { setCapDraft(capUsd); setEditingCap(true); }}
      title="Click to edit cap">${capUsd}</div>
  )}
</div>
```

- [ ] **Step 3:** Add to `CostsModule.css`:

```css
.oc-costs-cap-val { cursor: pointer; border-bottom: 1px dashed var(--oc-border-ctl); }
.oc-costs-cap-val:hover { border-color: var(--oc-build); }
.oc-costs-cap-input { background: var(--oc-bg-input); border: 1px solid var(--oc-build); border-radius: 5px; padding: 3px 8px; color: var(--oc-text); font-size: 13px; font-family: var(--oc-font-mono); width: 80px; outline: none; }
```

- [ ] **Step 4:** Commit.

```bash
git add app/src/console/CostsModule.jsx app/src/console/CostsModule.css app/src/console/ConsoleShell.jsx
git commit -m "feat(app): D1 CostsModule inline cap editing"
```

---

## Task D2: Wire wallet Top-Up to server

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`
- Modify: `app/src/console/CostsModule.jsx`
- Modify: `app/src/console/CostsModule.css`

- [ ] **Step 1:** In `app/main.js`, after the `clipboard:write` handler:

```js
const WALLET_SERVER_URL = process.env.WALLET_SERVER_URL || 'http://localhost:3000';

ipcMain.handle('wallet:topup', async (_e, { amountUsd, jwt }) => {
  if (!jwt) return { ok: false, error: 'Not authenticated. Log in via Settings.' };
  try {
    const res = await fetch(WALLET_SERVER_URL + '/topup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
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

- [ ] **Step 2:** In `app/preload.js`, add to the `aal` object:

```js
wallet: {
  topup: (amountUsd) => {
    const jwt = cachedAuth0Token;
    return ipcRenderer.invoke('wallet:topup', { amountUsd, jwt });
  },
  balance: () => ipcRenderer.invoke('ledger:read'),
},
```

(`cachedAuth0Token` is the variable that holds the last Auth0 token, already managed in
preload.js by the existing `auth0:login` flow. If the variable name differs, read preload.js
first and use the actual name.)

- [ ] **Step 3:** In `CostsModule.jsx`, enable the Top-Up button:

```jsx
const [topping, setTopping] = React.useState(false);
const [topupStatus, setTopupStatus] = React.useState(null);

async function handleTopUp() {
  setTopping(true);
  setTopupStatus(null);
  const result = await window.aal.wallet.topup(5);
  setTopping(false);
  setTopupStatus(result.ok
    ? { ok: true, msg: result.checkoutUrl ? 'Stripe checkout opened in browser.' : 'Top-up initiated.' }
    : { ok: false, msg: result.error || 'Top-up failed.' });
}
```

Replace the disabled Top-Up button:

```jsx
<button type="button" className="oc-costs-topup" onClick={handleTopUp} disabled={topping}>
  {topping ? '...' : 'Top-Up'}
</button>
{topupStatus && (
  <div className={'oc-costs-topup-status' + (topupStatus.ok ? ' ok' : ' fail')}>{topupStatus.msg}</div>
)}
```

- [ ] **Step 4:** Add to `CostsModule.css`:

```css
.oc-costs-topup:disabled { opacity: 0.5; cursor: not-allowed; }
.oc-costs-topup-status { font-size: 10px; margin-top: 4px; text-align: center; }
.oc-costs-topup-status.ok { color: var(--oc-build); }
.oc-costs-topup-status.fail { color: var(--oc-error); }
```

- [ ] **Step 5:** Run `npx jest app/src && (cd app && npm run build)`.

- [ ] **Step 6:** Commit.

```bash
git add app/main.js app/preload.js app/src/console/CostsModule.jsx app/src/console/CostsModule.css
git commit -m "feat(app): D2 wire wallet Top-Up to Stripe server via Auth0 JWT"
```

---

## Verification

```bash
npx jest app/src
cd app && npm run build
```

Manual checks:
1. Chats tab: run ends, log entry appears, click to expand, x deletes it.
2. Memory tab: vault files listed, search filters, View opens content modal, x removes entry.
3. Files tab: work directory listed, double-click opens file in OS app, Copy button copies path.
4. Bots tab: click a provider card, detail panel expands below grid.
5. Costs tab: click CAP value, input appears, Enter commits new value.
6. Costs tab: click Top-Up with Auth0 session active, Stripe checkout URL opens in browser.

## Self-Review

- [ ] No literal U+25CF, U+2713, U+2192 in any Write/Edit payload.
- [ ] `window.aal.shell`, `window.aal.memory`, `window.aal.clipboard`, `window.aal.wallet`
  all added to preload before components that consume them.
- [ ] `fileRowsFromTree` exports `fullPath` -- verified by test.
- [ ] Path-escape guard in `memory:read` and `memory:delete` (startsWith VAULT_ROOT).
- [ ] Top-Up minimum ($5 default) is enforced server-side at $10 -- the client passes 5,
  the server rejects with a clear error. Either raise the client default to 10 or accept
  the server error message surfacing to the user.
