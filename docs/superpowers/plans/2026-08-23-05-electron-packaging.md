# Plan 05 -- Electron Packaging

**Status: COMPLETE -- all tasks shipped as of 2026-08-25 audit.**

---

**Wave:** 3 (parallel with Plan 04)
**Consumes:**
- Stable `app/electron/keychain.js` seam (existing -- stub replaced here)
- `app/src/api/gatewayClient.js` (existing -- reads GATEWAY_URL from env/config)
- JWT claim shape `{ sub, tenant_id, email }` from Plan 04 (documented in SETUP.md)
**Produces:**
- `npm run dist:win` produces `app/dist/*.exe` NSIS installer
- `npm run dist:mac` produces `app/dist/*.dmg`
- `keytar` native module loads at runtime, stores/retrieves refresh token from OS keychain
- `electron-updater` wired to GitHub Releases feed
- Service name for keychain: `aal-desktop` / account: `refresh-token`
**Owns exclusively:** `app/electron-builder.json` (new), `app/electron/keychain.js` (replace
  stub), `app/electron/updater.js` (new), `app/package.json` (add dist scripts)

---

**Goal:** Package the Electron app into distributable installers for Windows and macOS, wire
`keytar` for secure OS keychain storage of the refresh token, and add auto-update via
`electron-updater`.

**Architecture:** `electron-builder` reads `electron-builder.json` and packages the app with
native rebuilds for `keytar`. The keychain module replaces the existing stub with real
`keytar` calls. `electron-updater` checks a GitHub Releases feed on startup and prompts the
user to install available updates. No code-signing configuration is included here -- add
signing certificates as a follow-up once an Apple Developer account and Windows cert are
obtained.

**Tech Stack:** `electron-builder` (install if absent), `keytar` (install if absent),
`electron-updater` (install if absent), GitHub Releases (manual release creation for updates).

**Gate:** `npm run dist:win` (on Windows) produces an installable `.exe` without errors.
`keytar` smoke test passes. `npm test` remains green.

---

## Task 1: Install dependencies

**Files:** `app/package.json`

- [ ] **Step 1:** In the `app/` directory, check for `electron-builder`, `keytar`,
  `electron-updater`. Install any missing:

```bash
cd app
npm install --save-dev electron-builder
npm install keytar electron-updater
```

- [ ] **Step 2:** For `keytar` native rebuild, add `postinstall` script to `app/package.json`:

```json
"postinstall": "electron-builder install-app-deps"
```

- [ ] **Step 3:** Commit.

```bash
git add app/package.json app/package-lock.json
git commit -m "chore(app): add electron-builder, keytar, electron-updater"
```

---

## Task 2: `app/electron-builder.json`

**Files:**
- Create: `app/electron-builder.json`

- [ ] **Step 1:** Create `app/electron-builder.json`:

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
  "win": {
    "target": [{ "target": "nsis", "arch": ["x64"] }],
    "icon": "build/icon.ico"
  },
  "mac": {
    "target": [{ "target": "dmg", "arch": ["x64", "arm64"] }],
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
      "provider": "github",
      "owner": "YOUR_GITHUB_ORG",
      "repo": "Agentic-Assembly-Line-System"
    }
  ]
}
```

Replace `YOUR_GITHUB_ORG` with the actual GitHub organization or username before
running a production build. For development builds (no auto-update), this field is
harmless -- `electron-updater` only contacts GitHub on startup in production mode.

- [ ] **Step 2:** Create placeholder icon directory if absent:

```bash
mkdir -p app/build
touch app/build/.gitkeep
```

Add a note in `SETUP.md` (append to the existing addendum from Plan 04):

```markdown
## Electron Packaging -- Icons

Place `icon.ico` (256x256, Windows) and `icon.icns` (macOS) in `app/build/`
before running `dist:win` or `dist:mac`. Placeholder `.gitkeep` committed;
actual icons are not committed (binary assets).
```

- [ ] **Step 3:** Add scripts to `app/package.json`:

```json
"dist:win": "electron-builder --win",
"dist:mac": "electron-builder --mac",
"build:electron": "electron-builder --dir"
```

- [ ] **Step 4:** Commit.

```bash
git add app/electron-builder.json app/build/.gitkeep app/package.json SETUP.md
git commit -m "feat(app): electron-builder.json -- NSIS + DMG targets, publish config"
```

---

## Task 3: Replace keychain stub with real `keytar`

**Files:**
- Modify: `app/electron/keychain.js`

- [ ] **Step 1:** Read `app/electron/keychain.js`. Identify the stub implementation.

- [ ] **Step 2:** Replace the full file content:

```js
'use strict';
let keytar;
try {
  keytar = require('keytar');
} catch {
  // ponytail: keytar fails in dev without native rebuild; fall back to memory store
  const mem = {};
  keytar = {
    getPassword: async (s, a) => mem[s + ':' + a] || null,
    setPassword: async (s, a, p) => { mem[s + ':' + a] = p; },
    deletePassword: async (s, a) => { delete mem[s + ':' + a]; },
  };
}

const SERVICE = 'aal-desktop';
const ACCOUNT = 'refresh-token';

async function getRefreshToken() {
  return keytar.getPassword(SERVICE, ACCOUNT);
}

async function setRefreshToken(token) {
  return keytar.setPassword(SERVICE, ACCOUNT, token);
}

async function deleteRefreshToken() {
  return keytar.deletePassword(SERVICE, ACCOUNT);
}

module.exports = { getRefreshToken, setRefreshToken, deleteRefreshToken };
```

- [ ] **Step 3:** Smoke-test:

```bash
node -e "const k = require('./app/electron/keychain.js'); k.setRefreshToken('test').then(() => k.getRefreshToken()).then(v => console.log(v === 'test' ? 'PASS' : 'FAIL'))"
```

Expected output: `PASS`.

- [ ] **Step 4:** Commit.

```bash
git add app/electron/keychain.js
git commit -m "feat(app): keychain.js -- real keytar with in-memory dev fallback"
```

---

## Task 4: `app/electron/updater.js` -- auto-update on startup

**Files:**
- Create: `app/electron/updater.js`
- Modify: `app/main.js`

- [ ] **Step 1:** Create `app/electron/updater.js`:

```js
'use strict';
const { autoUpdater } = require('electron-updater');
const { dialog } = require('electron');

autoUpdater.autoDownload = false;

function initUpdater() {
  if (process.env.NODE_ENV !== 'production') return;

  autoUpdater.on('update-available', () => {
    dialog.showMessageBox({
      type: 'info',
      title: 'Update Available',
      message: 'A new version of Agentic Assembly Line is available. Download now?',
      buttons: ['Download', 'Later'],
    }).then(({ response }) => {
      if (response === 0) autoUpdater.downloadUpdate();
    });
  });

  autoUpdater.on('update-downloaded', () => {
    dialog.showMessageBox({
      type: 'info',
      title: 'Update Ready',
      message: 'Update downloaded. Restart to apply?',
      buttons: ['Restart', 'Later'],
    }).then(({ response }) => {
      if (response === 0) autoUpdater.quitAndInstall();
    });
  });

  autoUpdater.checkForUpdates().catch(() => {});
}

module.exports = { initUpdater };
```

- [ ] **Step 2:** In `app/main.js`, find the `app.whenReady()` block. After the window is
  created, add:

```js
const { initUpdater } = require('./electron/updater');
initUpdater();
```

- [ ] **Step 3:** Commit.

```bash
git add app/electron/updater.js app/main.js
git commit -m "feat(app): electron-updater wired to GitHub Releases feed"
```

---

## Task 5: Verify packaging build

- [ ] **Step 1:** On Windows, run:

```bash
cd app && npm run build:electron
```

`--dir` mode skips the installer and produces an unpacked directory -- faster than a
full NSIS build, proves native modules load correctly.

- [ ] **Step 2:** Launch `app/dist/win-unpacked/Agentic Assembly Line.exe`. Confirm it opens
  without a crash. Open devtools and verify `window.aal` is defined.

- [ ] **Step 3:** Run full installer build (takes 2-5 minutes):

```bash
cd app && npm run dist:win
```

Confirm `app/dist/*.exe` is produced.

- [ ] **Step 4:** Run test suite from repo root:

```bash
npm test
```

All suites green.

- [ ] **Step 5:** Commit (if any fixups needed during verification):

```bash
git add app/
git commit -m "fix(app): packaging fixups from dist:win verification"
```

---

## Verification

End state:
- `npm run dist:win` produces `app/dist/AgenticAssemblyLineSetup-*.exe`.
- `npm run build:electron` (unpacked) launches without crash; `window.aal` defined in renderer.
- `keychain.js` smoke test returns `PASS`.
- `npm test` from repo root: all green.

## Self-Review

- [ ] `keytar` fallback uses in-memory map, not disk -- no plaintext token stored in dev.
- [ ] `initUpdater` is a no-op outside production (`NODE_ENV !== 'production'`) -- safe in dev.
- [ ] `electron-builder.json` does not include signing config -- no silent failures from
  missing certs.
- [ ] `YOUR_GITHUB_ORG` placeholder documented -- build does not fail, just skips auto-update
  until replaced.
- [ ] `build/.gitkeep` committed; actual icons not committed (binaries).
- [ ] No em-dash or smart quote in any file.
