# Desktop Updater Client Implementation Plan

> OVERRIDE (wave 3): the update feed is served by the canonical server at `https://api.greensidegaming.org/releases/` (shipped in A4, committed). Use that as the generic feed URL everywhere instead of greensidegaming.org. electron-builder `publish` block must use provider `generic` with that URL. Honor app/electron/config.js (API base already `https://api.greensidegaming.org`).

> For agentic workers: execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax.
> Run all commands from the repo root `E:\repos\AALS` in PowerShell 7 unless noted.

**Goal:** Replace the placeholder GitHub publish block and the hard-coded updater in the
Electron app with a generic feed at `https://greensidegaming.org/releases`, two channels
(stable, beta), a fixed artifact naming contract, a serializable updater state machine
(idle, checking, available, downloading, downloaded, error), and an `aal.updater` IPC surface
for the renderer. Dev runs (unpacked) never touch the updater.

**Architecture:** Three pure-ish units plus wiring.
1. `app/electron/updaterConfig.js` (new) holds the feed URL, channel-to-file mapping and the
   artifact name pattern. No Electron imports.
2. `app/electron/updater.js` (rewritten) exports `reduceUpdateState` (pure reducer),
   `shouldEnableUpdater` (packaged-app gate), `createUpdater` (dependency-injected
   controller that owns state, IPC handlers, event listeners and dialogs), and `initUpdater`
   (thin wrapper that loads `electron-updater` only when enabled).
3. `app/preload.js` exposes `aal.updater`; `app/main.js` passes real Electron objects into
   `initUpdater` at the existing call site (line 108).

Tests are Jest, run from the repo root with `npx jest`. `electron` and `electron-updater`
live under `app/node_modules`, not the root, so the test file mocks both with
`{ virtual: true }`. `updater.js` never imports `electron` at module top, so unit tests need
no Electron runtime.

**Tech stack:** Node 20, Electron 31 (main and preload), electron-updater ^6.8.9,
electron-builder ^26, Jest 29 (root `package.json`, `jest` config has no `testMatch`, so
`app/electron/*.test.js` is picked up by default).

---

## Seam contracts

### Inputs (consumed, not produced here)

| Input | Producer | Used for | Needed before |
|---|---|---|---|
| Feed host `https://greensidegaming.org/releases` serving `latest.yml`, `latest-mac.yml`, `beta.yml`, `beta-mac.yml` and the installers | Feed-server child of s6 `update-feed-publish` (Cloudflare proxy in front of the origin) | Real update checks at runtime | End-to-end check only, not unit tests |
| Code-signing identity (Windows and mac) | s6 `signing-notarization` plan | Signature verification passes on signed builds | Signed release only |
| Auth0 config, CSP, nav blocking | s2 and s6 `app-hardening-config` | Not needed here. The updater runs in the main process, so renderer CSP does not block it. | Not applicable |

### Outputs (provided to other plans)

**O1. Feed URL and channel contract (frozen by this plan):**

- Feed base URL: `https://greensidegaming.org/releases` (constant `FEED_URL`).
- Stable channel: electron-updater channel `latest`. Files: `latest.yml` (Windows),
  `latest-mac.yml` (mac).
- Beta channel: electron-updater channel `beta`. Files: `beta.yml` (Windows),
  `beta-mac.yml` (mac).
- Beta builds are published with `-c.publish.channel=beta` (see Task 1, CI note). Stable is the
  default in `electron-builder.json`.

**O2. Artifact naming contract:** `Agentic-Assembly-Line-<version>-<arch>.<ext>`

- Windows: `Agentic-Assembly-Line-<version>-x64.exe` (NSIS installer; the `.blockmap` sidecar
  is generated next to it).
- mac: `Agentic-Assembly-Line-<version>-x64.dmg`, `Agentic-Assembly-Line-<version>-arm64.dmg`,
  and matching `.zip` files. The zip is required because electron-updater applies mac
  updates from the zip, not the dmg.
- `productName` stays `Agentic Assembly Line`. Changing it would move Electron's `userData`
  directory and orphan keychain and settings data. The hyphenated slug is used only in
  `artifactName`, so there are no spaces in URLs.

**O3. IPC contract (main and renderer):**

| Channel | Direction | Renderer call | Returns |
|---|---|---|---|
| `updater:get-state` | invoke | `aal.updater.getState()` | state object |
| `updater:check` | invoke | `aal.updater.checkNow()` | `{ ok, reason? }` |
| `updater:download` | invoke | `aal.updater.downloadNow()` | `{ ok, reason? }` |
| `updater:install` | invoke | `aal.updater.installNow()` | `{ ok, reason? }` |
| `updater:state` | push (main to renderer) | `aal.updater.onState(cb)` returns unsubscribe | state object |

State object (plain JSON, all primitives):

```
{ status: 'idle'|'checking'|'available'|'downloading'|'downloaded'|'error',
  channel: 'stable'|'beta', version: string|null, percent: integer 0..100,
  message: string|null }
```

`reason` values: `disabled`, `busy`, `not-available`, `not-downloaded`, `error`.

**O4. Channel selection:** environment variable `AAL_UPDATE_CHANNEL` (`stable` default, or
`beta`; any other value falls back to `stable`). The renderer cannot choose the feed or the
channel. The IPC handlers take no arguments.

---

## File structure

| Path | Action | Responsibility |
|---|---|---|
| `app/electron-builder.json` | Modify | Remove GitHub placeholder; generic publish; artifact name; mac zip target |
| `app/electron/updaterConfig.js` | Create | FEED_URL, CHANNELS, ARTIFACT_NAME, resolveChannel, getFeedConfig |
| `app/electron/updater.js` | Rewrite | Reducer, gate, controller, IPC registration, initUpdater |
| `app/electron/updater.test.js` | Create | Jest tests for all of the above, plus preload and builder contract |
| `app/preload.js` | Modify | Add `updater` namespace to `aal` |
| `app/main.js` | Modify | Pass Electron objects into `initUpdater` (lines 108-109) |

Nothing else is touched. In particular `app/electron/keychain.js`, `oauth.js`, `tokenIpc.js`
and the s2 hardening files are out of scope.

---

## Task 1: Builder feed config

**Files:**
- Modify: `app/electron-builder.json`

- [ ] **Step 1.1: Replace the file with the new config.**

Overwrite `app/electron-builder.json` with exactly this content (UTF-8, no BOM, ASCII only):

```json
{
  "appId": "com.aal.desktop",
  "productName": "Agentic Assembly Line",
  "directories": {
    "output": "dist",
    "buildResources": "build"
  },
  "files": [
    "main.js",
    "preload.js",
    "electron/**/*",
    "src/**/*",
    "node_modules/**/*",
    "!node_modules/.cache",
    "!**/*.map"
  ],
  "artifactName": "Agentic-Assembly-Line-${version}-${arch}.${ext}",
  "win": {
    "target": [{ "target": "nsis", "arch": ["x64"] }],
    "icon": "build/icon.ico"
  },
  "mac": {
    "target": [
      { "target": "dmg", "arch": ["x64", "arm64"] },
      { "target": "zip", "arch": ["x64", "arm64"] }
    ],
    "icon": "build/icon.icns",
    "category": "public.app-category.developer-tools"
  },
  "nsis": {
    "oneClick": false,
    "allowToChangeInstallationDirectory": true,
    "installerIcon": "build/icon.ico",
    "uninstallerIcon": "build/icon.ico"
  },
  "publish": [
    {
      "provider": "generic",
      "url": "https://greensidegaming.org/releases",
      "channel": "latest"
    }
  ]
}
```

- [ ] **Step 1.2: Confirm the JSON parses.**

Run:
```powershell
node -e "JSON.parse(require('fs').readFileSync('app/electron-builder.json','utf8')); console.log('builder json ok')"
```
Expected output: `builder json ok`

- [ ] **Step 1.3: CI note (no edit here).**

The CI child publishes beta builds with a channel override instead of a second config file:
```powershell
npx --prefix app electron-builder --win -c.publish.channel=beta
```
Record this in the CI plan. Do not add a second publish entry here.

- [ ] **Step 1.4: Commit is deferred to Task 6.**

---

## Task 2: Write the failing test file (red)

**Files:**
- Create: `app/electron/updater.test.js`

- [ ] **Step 2.1: Create the test file with the content below.**

```javascript
'use strict';

const fs = require('fs');
const path = require('path');

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: jest.fn() },
  ipcRenderer: {
    send: jest.fn(),
    invoke: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
    removeAllListeners: jest.fn(),
  },
}), { virtual: true });

jest.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    on: jest.fn(),
    setFeedURL: jest.fn(),
    checkForUpdates: jest.fn(async () => ({})),
    downloadUpdate: jest.fn(async () => {}),
    quitAndInstall: jest.fn(),
  },
}), { virtual: true });

const { FEED_URL, ARTIFACT_NAME, CHANNELS, getFeedConfig, resolveChannel } = require('./updaterConfig');
const {
  createUpdater,
  initUpdater,
  reduceUpdateState,
  shouldEnableUpdater,
  CHANNEL_NAMES,
} = require('./updater');

const flush = () => new Promise((resolve) => setImmediate(resolve));

function makeAutoUpdater() {
  const listeners = {};
  return {
    listeners,
    autoDownload: true,
    on: jest.fn((evt, fn) => { listeners[evt] = fn; }),
    emit: (evt, ...args) => listeners[evt](...args),
    setFeedURL: jest.fn(),
    checkForUpdates: jest.fn(async () => ({})),
    downloadUpdate: jest.fn(async () => {}),
    quitAndInstall: jest.fn(),
  };
}

function fakeWindow() {
  return { isDestroyed: () => false, webContents: { send: jest.fn() } };
}

function makeUpdater(overrides = {}) {
  const autoUpdater = makeAutoUpdater();
  const win = fakeWindow();
  const deps = {
    enabled: true,
    channel: 'stable',
    autoUpdater,
    dialog: { showMessageBox: jest.fn(async () => ({ response: 1 })) },
    ipcMain: { handle: jest.fn() },
    getWindows: () => [win],
    ...overrides,
  };
  const updater = createUpdater(deps);
  return { updater, autoUpdater, win, deps };
}

function loadPreload() {
  let electron;
  jest.isolateModules(() => {
    electron = require('electron');
    require('../preload');
  });
  const api = electron.contextBridge.exposeInMainWorld.mock.calls.find((c) => c[0] === 'aal')[1];
  return { api, ipcRenderer: electron.ipcRenderer };
}

const BASE = Object.freeze({ status: 'idle', channel: 'stable', version: null, percent: 0, message: null });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

describe('builder feed contract', () => {
  const builder = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'electron-builder.json'), 'utf8'));

  test('publish is a generic provider at the feed URL on the stable channel', () => {
    expect(builder.publish).toEqual([{ provider: 'generic', url: FEED_URL, channel: 'latest' }]);
  });

  test('no GitHub placeholder remains', () => {
    expect(JSON.stringify(builder)).not.toMatch(/YOUR_GITHUB_ORG|"provider":\s*"github"/);
  });

  test('artifactName matches the exported contract', () => {
    expect(builder.artifactName).toBe(ARTIFACT_NAME);
    expect(ARTIFACT_NAME).toBe('Agentic-Assembly-Line-${version}-${arch}.${ext}');
  });

  test('mac ships a zip target alongside dmg', () => {
    const targets = builder.mac.target.map((t) => t.target);
    expect(targets).toEqual(expect.arrayContaining(['dmg', 'zip']));
  });
});

describe('updaterConfig', () => {
  test('feed URL is the greensidegaming releases host', () => {
    expect(FEED_URL).toBe('https://greensidegaming.org/releases');
  });

  test('channel file names match the contract', () => {
    expect(CHANNELS.stable).toEqual({ updaterChannel: 'latest', winFile: 'latest.yml', macFile: 'latest-mac.yml' });
    expect(CHANNELS.beta).toEqual({ updaterChannel: 'beta', winFile: 'beta.yml', macFile: 'beta-mac.yml' });
  });

  test('getFeedConfig returns the generic provider for stable and beta', () => {
    expect(getFeedConfig('stable')).toEqual({ provider: 'generic', url: FEED_URL, channel: 'latest' });
    expect(getFeedConfig('beta')).toEqual({ provider: 'generic', url: FEED_URL, channel: 'beta' });
  });

  test('unknown or missing channel falls back to stable', () => {
    expect(resolveChannel('nightly')).toBe('stable');
    expect(resolveChannel(undefined)).toBe('stable');
    expect(resolveChannel('__proto__')).toBe('stable');
    expect(getFeedConfig('bogus').channel).toBe('latest');
  });
});

describe('shouldEnableUpdater', () => {
  test('unpackaged (dev) runs are disabled even in production', () => {
    expect(shouldEnableUpdater({ isPackaged: false, env: { NODE_ENV: 'production' } })).toBe(false);
  });

  test('packaged runs are enabled when NODE_ENV is unset', () => {
    expect(shouldEnableUpdater({ isPackaged: true, env: {} })).toBe(true);
  });

  test('packaged runs with NODE_ENV=development are disabled', () => {
    expect(shouldEnableUpdater({ isPackaged: true, env: { NODE_ENV: 'development' } })).toBe(false);
  });
});

describe('reduceUpdateState', () => {
  test('checking sets status and clears message', () => {
    const next = reduceUpdateState({ ...BASE, message: 'old' }, { type: 'checking' });
    expect(next).toMatchObject({ status: 'checking', message: null });
  });

  test('available records the version and resets percent', () => {
    const next = reduceUpdateState({ ...BASE, percent: 50 }, { type: 'available', version: '1.2.0' });
    expect(next).toMatchObject({ status: 'available', version: '1.2.0', percent: 0 });
  });

  test('not-available returns to idle', () => {
    const next = reduceUpdateState({ ...BASE, status: 'checking' }, { type: 'not-available', version: '0.1.0' });
    expect(next).toMatchObject({ status: 'idle', version: '0.1.0' });
  });

  test('progress rounds and clamps percent into 0..100', () => {
    const s = (p) => reduceUpdateState(BASE, { type: 'progress', percent: p }).percent;
    expect(s(42.6)).toBe(43);
    expect(s(250)).toBe(100);
    expect(s(-5)).toBe(0);
    expect(s(NaN)).toBe(0);
    expect(s(undefined)).toBe(0);
  });

  test('downloaded sets status, version and percent 100', () => {
    const next = reduceUpdateState(BASE, { type: 'downloaded', version: '1.2.0' });
    expect(next).toMatchObject({ status: 'downloaded', version: '1.2.0', percent: 100 });
  });

  test('error keeps only the message, never the stack', () => {
    const err = new Error('boom');
    const next = reduceUpdateState(BASE, { type: 'error', error: err });
    expect(next).toMatchObject({ status: 'error', message: 'boom' });
    expect(Object.keys(next).sort()).toEqual(['channel', 'message', 'percent', 'status', 'version']);
  });

  test('error message is capped at 300 characters', () => {
    const next = reduceUpdateState(BASE, { type: 'error', error: new Error('x'.repeat(1000)) });
    expect(next.message).toHaveLength(300);
  });

  test('every reduced state survives a JSON round trip', () => {
    const states = [
      reduceUpdateState(BASE, { type: 'checking' }),
      reduceUpdateState(BASE, { type: 'available', version: '1.2.0' }),
      reduceUpdateState(BASE, { type: 'progress', percent: 10 }),
      reduceUpdateState(BASE, { type: 'downloaded', version: '1.2.0' }),
      reduceUpdateState(BASE, { type: 'error', error: new Error('e') }),
    ];
    for (const s of states) expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  test('unknown event returns the same object', () => {
    expect(reduceUpdateState(BASE, { type: 'nope' })).toBe(BASE);
  });
});

describe('dev skip', () => {
  test('disabled controller never touches autoUpdater on start', () => {
    const { updater, autoUpdater } = makeUpdater({ enabled: false });
    updater.start();
    expect(autoUpdater.on).not.toHaveBeenCalled();
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.getState().status).toBe('idle');
  });

  test('initUpdater in an unpackaged run skips electron-updater entirely', () => {
    const { autoUpdater } = require('electron-updater');
    const updater = initUpdater({
      app: { isPackaged: false },
      ipcMain: { handle: jest.fn() },
      dialog: { showMessageBox: jest.fn() },
      BrowserWindow: { getAllWindows: () => [] },
      env: { NODE_ENV: 'production' },
    });
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(updater.getState()).toMatchObject({ status: 'idle', channel: 'stable' });
  });
});

describe('feed configuration on start', () => {
  test('start sets the feed from config and checks once', async () => {
    const { updater, autoUpdater } = makeUpdater();
    await updater.start();
    expect(autoUpdater.autoDownload).toBe(false);
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({
      provider: 'generic',
      url: 'https://greensidegaming.org/releases',
      channel: 'latest',
    });
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  test('beta channel selects the beta feed file', async () => {
    const { updater, autoUpdater } = makeUpdater({ channel: 'beta' });
    await updater.start();
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith(expect.objectContaining({ channel: 'beta', url: FEED_URL }));
    expect(updater.getState().channel).toBe('beta');
  });
});

describe('event wiring and state transitions', () => {
  test('checking-for-update moves to checking and broadcasts to windows', () => {
    const { updater, autoUpdater, win } = makeUpdater();
    updater.start();
    autoUpdater.emit('checking-for-update');
    expect(updater.getState().status).toBe('checking');
    expect(win.webContents.send).toHaveBeenCalledWith('updater:state', expect.objectContaining({ status: 'checking' }));
  });

  test('destroyed windows are skipped when broadcasting', () => {
    const win = { isDestroyed: () => true, webContents: { send: jest.fn() } };
    const { updater, autoUpdater } = makeUpdater({ getWindows: () => [win] });
    updater.start();
    autoUpdater.emit('checking-for-update');
    expect(win.webContents.send).not.toHaveBeenCalled();
  });

  test('update-available with Later leaves the update available and does not download', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(updater.getState()).toMatchObject({ status: 'available', version: '1.2.0' });
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  test('update-available with Download starts the download', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(updater.getState().status).toBe('downloading');
  });

  test('download-progress updates percent while downloading', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('download-progress', { percent: 37.2 });
    expect(updater.getState()).toMatchObject({ status: 'downloading', percent: 37 });
  });

  test('update-downloaded moves to downloaded; Restart calls quitAndInstall', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    updater.start();
    autoUpdater.emit('update-downloaded', { version: '1.2.0' });
    expect(updater.getState()).toMatchObject({ status: 'downloaded', version: '1.2.0', percent: 100 });
    await flush();
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  test('update-downloaded with Later does not install', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    updater.start();
    autoUpdater.emit('update-downloaded', { version: '1.2.0' });
    await flush();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });

  test('update-not-available returns to idle', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('checking-for-update');
    autoUpdater.emit('update-not-available', { version: '0.1.0' });
    expect(updater.getState()).toMatchObject({ status: 'idle', version: '0.1.0' });
  });
});

describe('error surfacing', () => {
  test('autoUpdater error event lands in state with its message', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('error', new Error('net down'));
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'net down' });
  });

  test('a rejected check surfaces as error state and returns a reason', async () => {
    const { updater, autoUpdater } = makeUpdater();
    autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('ENOTFOUND greensidegaming.org'));
    const result = await updater.checkNow();
    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'ENOTFOUND greensidegaming.org' });
  });

  test('a failed download surfaces as error state', async () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    autoUpdater.downloadUpdate.mockRejectedValueOnce(new Error('sha512 mismatch'));
    const result = await updater.downloadNow();
    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'sha512 mismatch' });
  });

  test('a failed update prompt is surfaced, not left as an unhandled rejection', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockRejectedValueOnce(new Error('dialog closed'));
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'dialog closed' });
  });
});

describe('command guards', () => {
  test('downloadNow refuses unless an update is available', async () => {
    const { updater, autoUpdater } = makeUpdater();
    expect(await updater.downloadNow()).toEqual({ ok: false, reason: 'not-available' });
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  test('installNow refuses unless an update is downloaded', () => {
    const { updater, autoUpdater } = makeUpdater();
    expect(updater.installNow()).toEqual({ ok: false, reason: 'not-downloaded' });
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });

  test('checkNow refuses while a download is in flight', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('download-progress', { percent: 10 });
    return expect(updater.checkNow()).resolves.toEqual({ ok: false, reason: 'busy' });
  });

  test('disabled controller reports disabled from every command', async () => {
    const { updater } = makeUpdater({ enabled: false });
    expect(await updater.checkNow()).toEqual({ ok: false, reason: 'disabled' });
    expect(await updater.downloadNow()).toEqual({ ok: false, reason: 'disabled' });
    expect(updater.installNow()).toEqual({ ok: false, reason: 'disabled' });
  });
});

describe('IPC registration', () => {
  test('registers exactly the four invoke channels with the contract names', () => {
    const { deps } = makeUpdater();
    const names = deps.ipcMain.handle.mock.calls.map((c) => c[0]);
    expect(names).toEqual(['updater:get-state', 'updater:check', 'updater:download', 'updater:install']);
  });

  test('get-state handler returns a plain serialisable copy', () => {
    const { deps, updater } = makeUpdater();
    const handler = deps.ipcMain.handle.mock.calls.find((c) => c[0] === 'updater:get-state')[1];
    const out = handler({});
    expect(out).toEqual(updater.getState());
    expect(out).not.toBe(updater.getState());
  });

  test('CHANNEL_NAMES are the frozen contract strings', () => {
    expect(CHANNEL_NAMES).toEqual({
      getState: 'updater:get-state',
      check: 'updater:check',
      download: 'updater:download',
      install: 'updater:install',
      state: 'updater:state',
    });
  });
});

describe('preload aal.updater', () => {
  test('exposes the namespace with the agreed methods', () => {
    const { api } = loadPreload();
    expect(Object.keys(api.updater).sort()).toEqual(['checkNow', 'downloadNow', 'getState', 'installNow', 'off', 'onState']);
  });

  test('onState forwards state and its unsubscribe removes the same listener', () => {
    const { api, ipcRenderer } = loadPreload();
    const cb = jest.fn();
    const unsubscribe = api.updater.onState(cb);
    const handler = ipcRenderer.on.mock.calls.find((c) => c[0] === 'updater:state')[1];
    handler({}, { status: 'checking' });
    expect(cb).toHaveBeenCalledWith({ status: 'checking' });
    unsubscribe();
    expect(ipcRenderer.removeListener).toHaveBeenCalledWith('updater:state', handler);
  });

  test('preload uses the same channel strings as updater.js', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
    for (const name of Object.values(CHANNEL_NAMES)) {
      expect(src).toContain(`'${name}'`);
    }
  });
});
```

- [ ] **Step 2.2: Run the test file and confirm it fails for the right reason.**

Run:
```powershell
npx jest app/electron/updater.test.js --no-coverage
```
Expected: the suite fails at import with `Cannot find module './updaterConfig'` (and the
existing `updater.js` lacks `createUpdater`). No test passes. This is the red state.

- [ ] **Step 2.3: Do not commit yet.**

---

## Task 3: Config module (green for config tests)

**Files:**
- Create: `app/electron/updaterConfig.js`

- [ ] **Step 3.1: Create the file.**

```javascript
'use strict';

const FEED_URL = 'https://greensidegaming.org/releases';

const CHANNELS = Object.freeze({
  stable: Object.freeze({ updaterChannel: 'latest', winFile: 'latest.yml', macFile: 'latest-mac.yml' }),
  beta: Object.freeze({ updaterChannel: 'beta', winFile: 'beta.yml', macFile: 'beta-mac.yml' }),
});

const ARTIFACT_NAME = 'Agentic-Assembly-Line-${version}-${arch}.${ext}';

function resolveChannel(name) {
  return Object.prototype.hasOwnProperty.call(CHANNELS, name) ? name : 'stable';
}

function getFeedConfig(name) {
  const key = resolveChannel(name);
  return { provider: 'generic', url: FEED_URL, channel: CHANNELS[key].updaterChannel };
}

module.exports = { FEED_URL, CHANNELS, ARTIFACT_NAME, resolveChannel, getFeedConfig };
```

Note: `resolveChannel('__proto__')` returns `'stable'` because `hasOwnProperty` is false for
`__proto__` on a frozen literal. The test in Task 2 asserts this.

- [ ] **Step 3.2: Check for non-ASCII.**

Run:
```powershell
Select-String -Path app/electron/updaterConfig.js -Pattern '[^\x00-\x7F]'
```
Expected: no output.

- [ ] **Step 3.3: Re-run the tests.** Expected: config, builder contract, and
`shouldEnableUpdater` suites pass. The rest still fail on `createUpdater` being undefined.

```powershell
npx jest app/electron/updater.test.js --no-coverage -t "builder feed contract|updaterConfig|shouldEnableUpdater"
```
Expected: `Tests: 11 passed, 35 skipped` (4 builder + 4 config + 3 gate). Builder tests read
`app/electron-builder.json` from Task 1.

---

## Task 4: Updater controller (red then green)

**Files:**
- Rewrite: `app/electron/updater.js`

- [ ] **Step 4.1: Replace `app/electron/updater.js` with the content below.**

```javascript
'use strict';

const { getFeedConfig, resolveChannel } = require('./updaterConfig');

const CHANNEL_NAMES = Object.freeze({
  getState: 'updater:get-state',
  check: 'updater:check',
  download: 'updater:download',
  install: 'updater:install',
  state: 'updater:state',
});

const BUSY_STATUSES = Object.freeze(['checking', 'downloading', 'downloaded']);

function initialState(channel) {
  return { status: 'idle', channel, version: null, percent: 0, message: null };
}

function clampPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function errorMessage(err) {
  const text = err && err.message ? String(err.message) : String(err || 'Unknown updater error');
  return text.slice(0, 300);
}

function reduceUpdateState(state, event) {
  switch (event.type) {
    case 'checking':
      return { ...state, status: 'checking', message: null };
    case 'available':
      return { ...state, status: 'available', version: event.version || null, percent: 0, message: null };
    case 'not-available':
      return { ...state, status: 'idle', version: event.version || null, percent: 0, message: null };
    case 'progress':
      return { ...state, status: 'downloading', percent: clampPercent(event.percent), message: null };
    case 'downloaded':
      return { ...state, status: 'downloaded', version: event.version || state.version, percent: 100, message: null };
    case 'error':
      return { ...state, status: 'error', message: errorMessage(event.error) };
    default:
      return state;
  }
}

function shouldEnableUpdater({ isPackaged, env }) {
  if (isPackaged !== true) return false;
  return env.NODE_ENV !== 'development';
}

function createUpdater({ enabled, channel, autoUpdater, dialog, ipcMain, getWindows }) {
  let state = initialState(channel);

  function publish(next) {
    state = next;
    for (const win of getWindows()) {
      if (!win.isDestroyed()) win.webContents.send(CHANNEL_NAMES.state, { ...state });
    }
  }

  function apply(event) {
    publish(reduceUpdateState(state, event));
  }

  function fail(err) {
    console.error('[updater]', errorMessage(err));
    apply({ type: 'error', error: err });
  }

  function getState() {
    return { ...state };
  }

  async function checkNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (BUSY_STATUSES.includes(state.status)) return { ok: false, reason: 'busy' };
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      fail(err);
      return { ok: false, reason: 'error' };
    }
  }

  async function downloadNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (state.status !== 'available') return { ok: false, reason: 'not-available' };
    apply({ type: 'progress', percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      fail(err);
      return { ok: false, reason: 'error' };
    }
  }

  function installNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (state.status !== 'downloaded') return { ok: false, reason: 'not-downloaded' };
    autoUpdater.quitAndInstall();
    return { ok: true };
  }

  ipcMain.handle(CHANNEL_NAMES.getState, () => getState());
  ipcMain.handle(CHANNEL_NAMES.check, () => checkNow());
  ipcMain.handle(CHANNEL_NAMES.download, () => downloadNow());
  ipcMain.handle(CHANNEL_NAMES.install, () => installNow());

  function promptDownload() {
    return dialog.showMessageBox({
      type: 'info',
      title: 'Update Available',
      message: 'A new version of Agentic Assembly Line is available. Download now?',
      buttons: ['Download', 'Later'],
    }).then(({ response }) => (response === 0 ? downloadNow() : null))
      .catch(fail);
  }

  function promptInstall() {
    return dialog.showMessageBox({
      type: 'info',
      title: 'Update Ready',
      message: 'Update downloaded. Restart to apply?',
      buttons: ['Restart', 'Later'],
    }).then(({ response }) => (response === 0 ? installNow() : null))
      .catch(fail);
  }

  function start() {
    if (!enabled) return undefined;
    autoUpdater.autoDownload = false;
    autoUpdater.setFeedURL(getFeedConfig(channel));
    autoUpdater.on('checking-for-update', () => apply({ type: 'checking' }));
    autoUpdater.on('update-available', (info) => {
      apply({ type: 'available', version: info && info.version });
      promptDownload();
    });
    autoUpdater.on('update-not-available', (info) => apply({ type: 'not-available', version: info && info.version }));
    autoUpdater.on('download-progress', (p) => apply({ type: 'progress', percent: p && p.percent }));
    autoUpdater.on('update-downloaded', (info) => {
      apply({ type: 'downloaded', version: info && info.version });
      promptInstall();
    });
    autoUpdater.on('error', (err) => fail(err));
    return checkNow();
  }

  return { getState, checkNow, downloadNow, installNow, start };
}

function initUpdater({ app, ipcMain, dialog, BrowserWindow, env = process.env }) {
  const enabled = shouldEnableUpdater({ isPackaged: app.isPackaged, env });
  const autoUpdater = enabled ? require('electron-updater').autoUpdater : null;
  const updater = createUpdater({
    enabled,
    channel: resolveChannel(env.AAL_UPDATE_CHANNEL),
    autoUpdater,
    dialog,
    ipcMain,
    getWindows: () => BrowserWindow.getAllWindows(),
  });
  updater.start();
  return updater;
}

module.exports = { initUpdater, createUpdater, reduceUpdateState, shouldEnableUpdater, CHANNEL_NAMES };
```

Design notes for the implementer (no comments belong in the file):
- `downloadNow` applies a 0-percent progress before awaiting, so a second click from the
  renderer or the dialog sees `downloading` and gets `not-available`. This prevents double
  downloads.
- `installNow` is synchronous because `quitAndInstall` does not return a promise.
- Signature verification is not disabled anywhere. Before the first signed build, run
  `Select-String -Path node_modules/electron-updater/out/*.js -Pattern verifyUpdateCodeSignature`
  from `app/` and confirm the Windows path verifies by default. If it is an explicit opt-in
  flag, add `autoUpdater.verifyUpdateCodeSignature = true;` inside `start()` under
  `if (process.platform === 'win32')`. Record the result in the commit message.

- [ ] **Step 4.2: Run the full updater test file.**

```powershell
npx jest app/electron/updater.test.js --no-coverage
```
Expected: all suites pass. Expected summary line: `Tests:       46 passed, 46 total`. If a test fails, fix `updater.js` (not the test) unless the test
contradicts the contract in O1 to O4.

- [ ] **Step 4.3: Run the whole root suite to confirm no regression.**

```powershell
npx jest --no-coverage
```
Expected: `Test Suites:` with every suite passing, including the existing
`app/electron/keychain.test.js`, `oauth.test.js` and `tokenIpc.test.js`. If a pre-existing
suite was already failing before this plan, record its name and do not fix it here.

---

## Task 5: Preload and main wiring

**Files:**
- Modify: `app/preload.js`
- Modify: `app/main.js` (lines 108-109)

- [ ] **Step 5.1: Add the `updater` namespace to `app/preload.js`.**

Use the Edit tool. Replace this exact block:

```
    balance: () => ipcRenderer.invoke('ledger:read'),
  },
});
```

with:

```
    balance: () => ipcRenderer.invoke('ledger:read'),
  },
  updater: {
    getState:    () => ipcRenderer.invoke('updater:get-state'),
    checkNow:    () => ipcRenderer.invoke('updater:check'),
    downloadNow: () => ipcRenderer.invoke('updater:download'),
    installNow:  () => ipcRenderer.invoke('updater:install'),
    onState: (cb) => {
      const handler = (_e, state) => cb(state);
      ipcRenderer.on('updater:state', handler);
      return () => ipcRenderer.removeListener('updater:state', handler);
    },
    off: () => ipcRenderer.removeAllListeners('updater:state'),
  },
});
```

Rationale: preload runs in the sandboxed bridge and cannot `require` relative files, so the
channel strings are duplicated here. The Task 2 test keeps the copies in sync.

- [ ] **Step 5.2: Wire `initUpdater` in `app/main.js`.**

Use the Edit tool. Replace this exact text:

```
  const { initUpdater } = require('./electron/updater');
  initUpdater();
```

with:

```
  const { initUpdater } = require('./electron/updater');
  initUpdater({ app, ipcMain, dialog, BrowserWindow, env: process.env });
```

`app`, `ipcMain`, `dialog` and `BrowserWindow` are already imported on line 1 of `main.js`.

- [ ] **Step 5.3: Re-run the full updater test file.**

```powershell
npx jest app/electron/updater.test.js --no-coverage
```
Expected: all tests pass, including the preload suite (`loadPreload` requires `../preload`
against the virtual `electron` mock).

- [ ] **Step 5.4: Check syntax of the edited Electron files.**

```powershell
node --check app/main.js; node --check app/preload.js; node --check app/electron/updater.js; node --check app/electron/updaterConfig.js
```
Expected: no output from any of the four commands (exit code 0 each).

---

## Task 6: ASCII check, packaging check, and commit

**Files:** none new.

- [ ] **Step 6.1: ASCII-only check on every touched file.**

```powershell
Select-String -Path app/electron-builder.json, app/electron/updaterConfig.js, app/electron/updater.js, app/electron/updater.test.js, app/preload.js, app/main.js -Pattern '[^\x00-\x7F]'
```
Expected: no output. Note `app/main.js` may already contain non-ASCII characters from before
this plan. If it does, do not change them; only confirm that this plan added none
(`git diff -U0 app/main.js | Select-String -Pattern '^\+.*[^\x00-\x7F]'` must print nothing).

- [ ] **Step 6.2: Vite build of the renderer (sanity, must not regress).**

```powershell
npm --prefix app run build
```
Expected: exits 0 and the output ends with a line like `built in <n>s` and lists
`dist/index.html`. Do not treat exit 0 alone as proof; confirm `app/dist/index.html` exists
afterwards with `Test-Path app/dist/index.html` (expected `True`).

- [ ] **Step 6.3: Unpacked electron-builder run, then inspect the feed config it writes.**

```powershell
npm --prefix app run build:electron
```
Expected: the command ends with `packaging` lines and no `publish` attempt (`--dir` does not
publish). Then:

```powershell
Get-Content app/dist/win-unpacked/resources/app-update.yml
```
Expected content contains these two lines (order may vary):
```
provider: generic
url: https://greensidegaming.org/releases
```
If `app-update.yml` is missing, record the failure and stop. Do not change the config to
make it pass.

- [ ] **Step 6.4: Re-run the full root suite once more.**

```powershell
npx jest --no-coverage
```
Expected: every suite passes. Paste the `Tests:` summary line into the commit body.

- [ ] **Step 6.5: Confirm the branch is not main, then commit.**

```powershell
git rev-parse --abbrev-ref HEAD
```
Expected: a feature branch name (the current branch is `feat/ouroboros-console`). If the output
is `main` or `master`, create a branch first with `git checkout -b feat/s6-updater-client`.

```powershell
git add app/electron-builder.json app/electron/updaterConfig.js app/electron/updater.js app/electron/updater.test.js app/preload.js app/main.js
git commit -m @'
feat(app): generic updater feed, updater state machine, aal.updater IPC

- electron-builder: generic publish at greensidegaming.org/releases, stable
  channel by default, Agentic-Assembly-Line-<version>-<arch>.<ext> artifacts,
  mac zip target for electron-updater.
- updaterConfig: feed URL, channel file map, artifact pattern.
- updater: pure reducer over idle/checking/available/downloading/downloaded/error,
  packaged-only gate, IPC handlers, update prompts routed through the state.
- preload: aal.updater namespace with onState unsubscribe.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```
Expected: a commit hash is printed. Do not push; push is a separate decision.

---

## Self-review checklist (for the executor)

- [ ] `FEED_URL` is the only place the host string lives in JS. The builder JSON repeats it
      and the test in Task 2 keeps them equal.
- [ ] No `github` provider and no `YOUR_GITHUB_ORG` remain anywhere under `app/`:
      `Select-String -Path app/electron-builder.json -Pattern 'github|YOUR_GITHUB_ORG'`
      prints nothing.
- [ ] Dev runs never call `require('electron-updater')` (the `initUpdater` gate).
- [ ] Renderer cannot pass a feed or channel: every handler is zero-argument.
- [ ] `state` objects contain only primitives, so `structuredClone` and IPC work.
- [ ] Error text never contains a stack trace (`errorMessage` uses `err.message` only).

## Out of scope for this plan

- Feed server, CI publishing, and the download page (other s6 children that consume O1 and O2).
- Renderer UI for `aal.updater` (web client section 5).
- Code-signing certificates and notarization (s6 `signing-notarization`).
- Electron hardening (CSP, navigation blocking) and Auth0 config (s6 `app-hardening-config`).
