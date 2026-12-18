# Download Page, Install Docs and Release Runbook - Execution Plan

> OVERRIDE (wave 5, owner): there is no web host plan for greensidegaming.org beyond a static download page: produce `web/download.html` (served at https://api.greensidegaming.org/web/download.html) and a copy-ready snippet for the marketing site; links point to https://api.greensidegaming.org/releases/<file>. Pending owner decision (note, do not block): electron-builder latest.yml uses SHA-512 not SHA-256; macOS updater artifact is .zip while a .dmg is the installer.

> For agentic workers: execute task-by-task with TDD. Steps use checkbox syntax.
> Leaf plan. Sized for one execution session (~100k tokens).

**Parent:** s6-desktop-release / release-ci-download-docs
**ADR:** docs/superpowers/adrs/0002-launch-readiness-scope.md (section 6, Desktop app release)
**Decomposition note:** leaf. Three deliverables (one static page with a tested pure module, two Markdown docs) fit one session. Sibling outputs are consumed only through the seam contracts below, so the plan is executable before the release-workflow child lands; the verification steps that depend on siblings are marked **[needs sibling]**.

---

## Goal

Ship the public download surface for the Electron desktop app on greensidegaming.org:

1. A static download page that detects the visitor OS in the browser, reads the update feed (`latest.yml` for Windows, `latest-mac.yml` for macOS), links to the newest NSIS `.exe` or macOS `.dmg`, shows the published SHA-512 digest, and shows SmartScreen and Gatekeeper first-run guidance plus system requirements.
2. `docs/install.md`: per-OS install steps, how to verify the download checksum, first-run warnings.
3. `docs/release/RELEASING.md`: release checklist built on the version-bump and tag helper, dry-run procedure, rollback, and how to pull a bad release from the feed.

Out of scope: building or signing installers (signing-notarization.md), the release workflow itself (release-workflow child), serving routes in `orchestrator/server.js` (s1 and s5), and the Electron app code.

## Seam contracts

### Inputs this plan needs

| # | Input | Owner | Assumed value (verify before merge) |
|---|-------|-------|--------------------------------------|
| I1 | Public feed base URL | s5 / s4 serving decision | `https://greensidegaming.org/downloads/` (must end with `/`) |
| I2 | Windows feed file | release-workflow child | `latest.yml` at feed base; electron-builder NSIS format |
| I3 | macOS feed file | release-workflow child | `latest-mac.yml` at feed base; lists `.zip` (updater) and `.dmg` (human download) |
| I4 | Installer artifact names | release-workflow child | Electron-builder default NSIS name plus `.dmg`; the page never hard-codes names, it reads `url` from the feed |
| I5 | Feed hash algorithm | release-workflow child | electron-builder writes **SHA-512 base64** (`sha512:` key), not SHA-256. The owner request said SHA256. This plan follows the feed as written. If the owner requires SHA-256, the release-workflow child must add a `sha256:` key per file and the parser (`pickInstaller`) must read it; see Task 1 note. |
| I6 | Version and tag helper | release-workflow child | `scripts/release-tag.js` supporting `--bump patch|minor|major` and `--dry-run`; prints the planned version change and tag, exits 0 |
| I7 | Static serving of `web/` by canonical server | s1 (orchestrator/server.js) | `download.html`, `download.css`, `download.js`, `download-feed.mjs` served with correct MIME (`text/javascript` for `.js` and `.mjs`) |
| I8 | Windows and macOS target arch and minimum OS | packaging config (`app/electron-builder.json`) | Windows x64 NSIS; macOS universal or arm64+x64 DMG. Requirements text in Task 2 must match this. |

### Outputs this plan provides

| # | Output | Consumer |
|---|--------|----------|
| O1 | `web/download.html` public page at `/download.html` | s5 (link from `web/index.html` nav), s7 (docs index) |
| O2 | `web/download-feed.mjs` exports `parseLatestYml`, `detectPlatform`, `pickInstaller` | `web/download.js`, `web/test/download-feed.test.mjs` |
| O3 | `docs/install.md` | Linked from download page; release-workflow child may link from GitHub release body |
| O4 | `docs/release/RELEASING.md` | Operator runbook; s4 deploy plan references rollback steps |
| O5 | Meta tag `update-feed-base` contract | Runtime config in s5 may override the default by editing this meta tag or by replacing it at serve time |

## Files touched (exact)

Create:
- `web/download.html`
- `web/download.css`
- `web/download.js`
- `web/download-feed.mjs`
- `web/test/download-feed.test.mjs`
- `docs/install.md`
- `docs/release/RELEASING.md`

Do NOT touch: `web/index.html`, `web/style.css`, `orchestrator/server.js`, `app/**`, `scripts/**`, `.github/**`.

---

## Task 1: Pure feed module with tests (TDD)

Why a `.mjs` file: the page is loaded as an ES module in the browser, and the same file must be importable by `node --test`. The `.mjs` extension makes it ESM regardless of the root `package.json` `type` field.

### Step 1.1: Write the failing test

Create `E:\repos\AALS\web\test\download-feed.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLatestYml, pickInstaller, detectPlatform } from '../download-feed.mjs';

const BASE = 'https://greensidegaming.org/downloads/';

const WIN_YML = [
  'version: 0.1.0',
  'files:',
  '  - url: Agentic-Assembly-Line-Setup-0.1.0.exe',
  '    sha512: WINHASH==',
  '    size: 90112000',
  'path: Agentic-Assembly-Line-Setup-0.1.0.exe',
  'sha512: WINHASH==',
  "releaseDate: '2026-12-17T10:00:00.000Z'",
  '',
].join('\n');

const MAC_YML = [
  'version: 0.1.0',
  'files:',
  '  - url: Agentic-Assembly-Line-0.1.0-mac.zip',
  '    sha512: ZIPHASH==',
  '    size: 100000000',
  '  - url: Agentic-Assembly-Line-0.1.0.dmg',
  '    sha512: DMGHASH==',
  '    size: 110000000',
  'path: Agentic-Assembly-Line-0.1.0-mac.zip',
  'sha512: ZIPHASH==',
  "releaseDate: '2026-12-17T10:00:00.000Z'",
  '',
].join('\n');

test('parseLatestYml reads top-level keys and the files list', () => {
  const feed = parseLatestYml(WIN_YML);
  assert.equal(feed.version, '0.1.0');
  assert.equal(feed.path, 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(feed.releaseDate, '2026-12-17T10:00:00.000Z');
  assert.equal(feed.files.length, 1);
  assert.equal(feed.files[0].sha512, 'WINHASH==');
  assert.equal(feed.files[0].size, 90112000);
});

test('parseLatestYml returns every file entry for macOS', () => {
  const feed = parseLatestYml(MAC_YML);
  assert.equal(feed.files.length, 2);
  assert.equal(feed.files[1].url, 'Agentic-Assembly-Line-0.1.0.dmg');
});

test('parseLatestYml tolerates CRLF line endings and comments', () => {
  const feed = parseLatestYml('# generated\r\n' + WIN_YML.replace(/\n/g, '\r\n'));
  assert.equal(feed.version, '0.1.0');
  assert.equal(feed.files.length, 1);
});

test('pickInstaller selects the .exe for win', () => {
  const inst = pickInstaller(parseLatestYml(WIN_YML), 'win', BASE);
  assert.equal(inst.name, 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(inst.url, BASE + 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(inst.sha512, 'WINHASH==');
  assert.equal(inst.size, 90112000);
});

test('pickInstaller selects the .dmg, not the .zip, for mac', () => {
  const inst = pickInstaller(parseLatestYml(MAC_YML), 'mac', BASE);
  assert.equal(inst.name, 'Agentic-Assembly-Line-0.1.0.dmg');
  assert.equal(inst.sha512, 'DMGHASH==');
});

test('pickInstaller percent-encodes names with spaces', () => {
  const yml = WIN_YML.replace('Agentic-Assembly-Line-Setup-0.1.0.exe', 'Agentic Line 0.1.0.exe');
  const inst = pickInstaller(parseLatestYml(yml), 'win', BASE);
  assert.equal(inst.url, BASE + 'Agentic%20Line%200.1.0.exe');
});

test('pickInstaller refuses a cross-origin download URL', () => {
  const yml = WIN_YML.replace('Agentic-Assembly-Line-Setup-0.1.0.exe', 'https://evil.example/x.exe');
  assert.equal(pickInstaller(parseLatestYml(yml), 'win', BASE), null);
});

test('pickInstaller returns null for unknown platforms and missing extensions', () => {
  assert.equal(pickInstaller(parseLatestYml(WIN_YML), 'other', BASE), null);
  assert.equal(pickInstaller(parseLatestYml(WIN_YML), 'mac', BASE), null);
});

test('detectPlatform classifies desktop browsers', () => {
  assert.equal(detectPlatform('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'win');
  assert.equal(detectPlatform('MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.equal(detectPlatform('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)'), 'other');
});

test('detectPlatform does not treat Darwin as Windows and iOS as macOS', () => {
  assert.equal(detectPlatform('Darwin', 'Darwin'), 'mac');
  assert.equal(detectPlatform('iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'other');
});
```

### Step 1.2: Run the test, expect failure

Command (PowerShell 7 from `E:\repos\AALS`):

```powershell
node --test web/test/download-feed.test.mjs
```

Expected output: failure with `Cannot find module '...web\download-feed.mjs'` (or `ERR_MODULE_NOT_FOUND`), `# fail 1` or more, exit code 1.

### Step 1.3: Implement the module

Create `E:\repos\AALS\web\download-feed.mjs`:

```js
const TOP_KEYS = new Set(['version', 'path', 'sha512', 'releaseDate']);
const EXT_FOR_PLATFORM = { win: '.exe', mac: '.dmg' };

function unquote(raw) {
  const v = raw.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) {
    return v.slice(1, -1);
  }
  return v;
}

function setFileField(file, key, raw) {
  const value = unquote(raw);
  if (key === 'size') {
    const n = Number(value);
    file.size = Number.isFinite(n) ? n : null;
  } else {
    file[key] = value;
  }
}

export function parseLatestYml(text) {
  const feed = { version: null, path: null, sha512: null, releaseDate: null, files: [] };
  let inFiles = false;
  let current = null;
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (/^files:\s*$/.test(line)) {
      inFiles = true;
      continue;
    }
    const top = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (top) {
      inFiles = false;
      if (TOP_KEYS.has(top[1])) feed[top[1]] = unquote(top[2]);
      continue;
    }
    if (!inFiles) continue;
    const item = line.match(/^\s*-\s+([A-Za-z]+):\s*(.*)$/);
    if (item) {
      current = {};
      feed.files.push(current);
      setFileField(current, item[1], item[2]);
      continue;
    }
    const field = line.match(/^\s+([A-Za-z]+):\s*(.*)$/);
    if (field && current) setFileField(current, field[1], field[2]);
  }
  return feed;
}

export function detectPlatform(platformHint, userAgent) {
  const hint = String(platformHint || '');
  const ua = String(userAgent || '');
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return 'other';
  if (/^win/i.test(hint) || /Windows/i.test(ua)) return 'win';
  if (/^mac/i.test(hint) || /Macintosh|Darwin/i.test(ua)) return 'mac';
  return 'other';
}

export function pickInstaller(feed, platform, baseUrl) {
  const ext = EXT_FOR_PLATFORM[platform];
  if (!ext) return null;
  const file = feed.files.find((f) => typeof f.url === 'string' && f.url.toLowerCase().endsWith(ext));
  if (!file) return null;
  let url;
  try {
    url = new URL(file.url, baseUrl);
  } catch {
    return null;
  }
  if (url.origin !== new URL(baseUrl).origin) return null;
  return {
    name: file.url.split('/').pop(),
    url: url.href,
    sha512: file.sha512 || null,
    size: file.size ?? null,
  };
}
```

Note for I5: if the owner requires SHA-256, add `sha256` to the `files` entries in the release workflow and change `pickInstaller` to return `sha256: file.sha256 || null` in addition to `sha512`, then add a test asserting it. Do not invent a SHA-256 value client-side.

### Step 1.4: Run the test, expect pass

```powershell
node --test web/test/download-feed.test.mjs
```

Expected output ends with:

```
# tests 9
# suites 0
# pass 9
# fail 0
```

Exit code 0. Also confirm the test count line says `# tests 9` (the file has nine `test(` blocks).

### Step 1.5: Commit

```powershell
git add web/download-feed.mjs web/test/download-feed.test.mjs
git commit -m "feat(web): pure update-feed parser for download page" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Download page (HTML, CSS, client script)

### Step 2.1: Create `E:\repos\AALS\web\download.html`

Use only ASCII. Structure (write exactly this content):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Download the Agentic Assembly Line</title>
  <meta name="update-feed-base" content="https://greensidegaming.org/downloads/">
  <link rel="stylesheet" href="/download.css">
</head>
<body>
  <main class="wrap">
    <h1>Download the Agentic Assembly Line</h1>
    <p id="status" class="status">Checking the latest release...</p>
    <div id="installers"></div>
    <p id="unsupported" class="note" hidden>The desktop app is available for Windows and macOS only.</p>

    <h2>System requirements</h2>
    <ul>
      <li>Windows: Windows 10 version 1809 or later, 64-bit (x64). Windows 11 supported.</li>
      <li>macOS: macOS 12 Monterey or later. Apple silicon and Intel supported.</li>
      <li>4 GB RAM minimum, 500 MB free disk space.</li>
      <li>Internet connection required for sign-in and hosted runs.</li>
    </ul>

    <h2>First-run warnings on Windows (SmartScreen)</h2>
    <ol>
      <li>Run the installer. If Windows shows "Windows protected your PC", click <strong>More info</strong>.</li>
      <li>Click <strong>Run anyway</strong>. Only do this for the installer you downloaded from this page.</li>
      <li>Warnings appear for new or unsigned builds. Signed releases show them less often as reputation builds.</li>
    </ol>

    <h2>First-run warnings on macOS (Gatekeeper)</h2>
    <ol>
      <li>Open the .dmg and drag the app into Applications.</li>
      <li>If macOS says the app cannot be opened, open <strong>System Settings</strong>, then <strong>Privacy and Security</strong>, scroll to the Security section, and click <strong>Open Anyway</strong>.</li>
      <li>Notarized releases open without this step. The message means the build is not notarized.</li>
    </ol>

    <p>Verify your download: see <a href="/install.html">install instructions</a> for checksum steps.</p>
  </main>
  <script type="module" src="/download.js"></script>
</body>
</html>
```

Note: the `/install.html` link assumes `docs/install.md` is also rendered or served at that path. If s5 does not serve Markdown, replace the link target with the GitHub-rendered URL of `docs/install.md` as an absolute link. Record which choice was made in the commit body.

Hard-coded `/download.css`, `/download.js`, `/install.html` use absolute paths. This matches s1 serving `web/` at the site root. If s5 mounts `web/` under a prefix, change all three together.

### Step 2.2: Create `E:\repos\AALS\web\download.css`

```css
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1d1f; background: #fafafa; }
.wrap { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
h1 { font-size: 1.9rem; margin: 0 0 16px; }
h2 { font-size: 1.2rem; margin-top: 32px; }
.status, .note { color: #555; }
.installer { background: #fff; border: 1px solid #e2e2e2; border-radius: 10px; padding: 18px 20px; margin: 16px 0; }
.installer h2 { margin: 0 0 8px; }
.installer code { word-break: break-all; font-size: 0.85rem; }
.button { display: inline-block; background: #2f6fed; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 600; }
.button:focus-visible, a:focus-visible { outline: 3px solid #9ec1ff; outline-offset: 2px; }
```

### Step 2.3: Create `E:\repos\AALS\web\download.js`

```js
import { parseLatestYml, pickInstaller, detectPlatform } from './download-feed.mjs';

const FEED_FILES = { win: 'latest.yml', mac: 'latest-mac.yml' };
const LABELS = { win: 'Windows', mac: 'macOS' };
const MB = 1024 * 1024;

function feedBaseUrl() {
  const meta = document.querySelector('meta[name="update-feed-base"]');
  const base = new URL(meta ? meta.content : '/downloads/', location.href);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base.href;
}

async function fetchFeed(base, file) {
  const res = await fetch(new URL(file, base), { cache: 'no-store' });
  if (!res.ok) throw new Error(`${file} returned ${res.status}`);
  return parseLatestYml(await res.text());
}

function renderInstaller(root, platform, installer, version) {
  const section = document.createElement('section');
  section.className = 'installer';

  const heading = document.createElement('h2');
  heading.textContent = `${LABELS[platform]} ${version}`;

  const link = document.createElement('a');
  link.className = 'button';
  link.href = installer.url;
  link.textContent = `Download for ${LABELS[platform]}`;

  const file = document.createElement('p');
  const sizeText = installer.size ? ` (${(installer.size / MB).toFixed(1)} MB)` : '';
  file.textContent = `File: ${installer.name}${sizeText}`;

  const sum = document.createElement('p');
  sum.textContent = 'SHA-512: ';
  const code = document.createElement('code');
  code.textContent = installer.sha512 || 'not published';
  sum.appendChild(code);

  section.append(heading, link, file, sum);
  root.appendChild(section);
}

async function main() {
  const base = feedBaseUrl();
  const platform = detectPlatform(navigator.userAgentData?.platform || navigator.platform, navigator.userAgent);
  const root = document.getElementById('installers');
  const status = document.getElementById('status');
  const unsupported = document.getElementById('unsupported');

  const settled = await Promise.allSettled(['win', 'mac'].map((p) => fetchFeed(base, FEED_FILES[p])));
  const order = platform === 'other' ? ['win', 'mac'] : [platform, platform === 'win' ? 'mac' : 'win'];
  let rendered = 0;
  for (const p of order) {
    const result = settled[p === 'win' ? 0 : 1];
    if (result.status !== 'fulfilled') continue;
    const installer = pickInstaller(result.value, p, base);
    if (!installer) continue;
    renderInstaller(root, p, installer, result.value.version);
    rendered++;
  }

  status.textContent = rendered ? '' : 'Downloads are temporarily unavailable. Please try again later.';
  if (platform === 'other') unsupported.hidden = false;
}

main();
```

Rules enforced: all dynamic text goes through `textContent`, never `innerHTML`. Links only come from `pickInstaller`, which rejects cross-origin URLs.

### Step 2.4: Manual check of the page shell

Serve `web/` statically from the repo root (no new dependencies):

```powershell
python -I -m http.server 8080 --directory E:\repos\AALS\web
```

Open `http://localhost:8080/download.html` in a browser. Because the meta points at `https://greensidegaming.org/downloads/`, the page will show the error text unless the feed is live. Expected: the status line reads "Downloads are temporarily unavailable. Please try again later." and the page layout renders with CSS applied. Stop the server with Ctrl+C.

Note: the paths in `download.html` are absolute (`/download.css`), so with `--directory web` they resolve. Verify CSS loads (the heading is styled, not default serif).

### Step 2.5: Commit

```powershell
git add web/download.html web/download.css web/download.js
git commit -m "feat(web): download page with OS detection and feed-driven links" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Live feed check **[needs sibling]**

Run only after the release-workflow child has published a test feed (or with a local fixture served at the feed base).

Fixture route for local testing without a release: create `E:\claude-tmp\claude\s\927604448525\scratchpad\feed\latest.yml` with the WIN_YML fixture from Task 1 and `latest-mac.yml` with MAC_YML, then serve the scratchpad folder on port 8081 and set the meta content temporarily to `http://localhost:8081/` in a scratch copy of `download.html` (do not commit that change).

Checks:

- Windows card shows `Agentic-Assembly-Line-Setup-0.1.0.exe` and its SHA-512 value.
- macOS card shows the `.dmg` (not the `.zip`).
- Browser devtools Network tab: both feed requests return 200 with `Content-Type` text/yaml or text/plain. The page does not depend on the MIME type because it uses `res.text()`.

Against the real feed (after the release-workflow child lands): repeat with `https://greensidegaming.org/downloads/`. If the real `latest.yml` uses SHA-256 instead, see note I5.

---

## Task 4: docs/install.md

### Step 4.1: Create `E:\repos\AALS\docs\install.md`

Write these sections in this order, in ASCII, at plain-English level:

1. **Title and scope.** "Install the Agentic Assembly Line desktop app". One sentence: the app signs in with your account and runs pipelines on the hosted service.
2. **Download.** Link to `https://greensidegaming.org/download.html`. Note the page picks the right file for your OS.
3. **Windows install.** Steps: run `Agentic-Assembly-Line-Setup-<version>.exe` (name shown on the download page), accept the installer prompts, launch from Start menu. Uninstall: Settings, Apps, select the app, Uninstall.
4. **macOS install.** Steps: open the `.dmg`, drag the app to Applications, launch from Applications. Uninstall: delete the app from Applications.
5. **Verify the checksum.** Explain that the download page lists the SHA-512 value from the release feed. Provide:
   - PowerShell 7:
     ```powershell
     $p = "$env:USERPROFILE\Downloads\Agentic-Assembly-Line-Setup-0.1.0.exe"
     $h = [System.Security.Cryptography.SHA512]::HashData([System.IO.File]::ReadAllBytes($p))
     [Convert]::ToBase64String($h)
     ```
     Expected: a base64 string that matches the `SHA-512` value on the download page character for character.
   - macOS Terminal:
     ```bash
     openssl dgst -sha512 -binary ~/Downloads/Agentic-Assembly-Line-0.1.0.dmg | openssl base64 -A
     ```
     Expected: the same base64 string as the download page.
   - If the strings differ, do not open the installer. Download again. If it still differs, report it.
   Use the exact file names shown on the download page; the examples use the 0.1.0 names.
6. **First-run warnings.** Copy the SmartScreen steps and Gatekeeper steps from `download.html` (same wording, so the two stay in sync; the RELEASING checklist includes a diff step).
7. **Troubleshooting.** Three entries: "Download page shows temporarily unavailable" (try later; check status page), "Checksum mismatch" (re-download), "App cannot connect" (check internet and that the sign-in window is not blocked by a firewall).
8. **Supported systems.** Same bullets as `download.html` system requirements.

Keep this file under 200 lines. No emoji. No em-dashes.

### Step 4.2: Commit

```powershell
git add docs/install.md
git commit -m "docs: install guide with checksum verification and first-run warnings" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: docs/release/RELEASING.md

### Step 5.1: Create `E:\repos\AALS\docs\release\RELEASING.md`

Required sections, in this order:

1. **Scope.** Covers the desktop app release (Electron, NSIS and DMG) and the feed. Hosted service deploys are in `docs/superpowers/plans/ras-launch/s4-deploy-infra.md` (not this file).
2. **Preconditions checklist** (checkbox list):
   - On `main`, clean working tree (`git status` shows nothing to commit).
   - `npm test` exits 0 at repo root.
   - `node --test web/test/download-feed.test.mjs` exits 0.
   - Signing secrets present in the release environment (see signing-notarization.md).
   - Cloudflare proxy reachable for `greensidegaming.org` (see s4).
3. **Version bump and tag (helper).** Explain `scripts/release-tag.js` (I6). Commands:
   ```powershell
   node scripts/release-tag.js --bump patch --dry-run
   ```
   Expected output (dry run writes nothing):
   ```
   DRY RUN: would set version 0.1.0 -> 0.1.1 in package.json and app/package.json
   DRY RUN: would create tag v0.1.1 on the current commit
   ```
   Exit code 0. Then the real run:
   ```powershell
   node scripts/release-tag.js --bump patch
   git push origin main
   git push origin v0.1.1
   ```
   The tag push triggers the release workflow.
4. **Build and publish.** The release workflow builds the NSIS `.exe` and the macOS `.dmg` and `.zip`, uploads them with `latest.yml` and `latest-mac.yml` to the feed host, and creates the GitHub release as a **draft**. Operator reviews, then publishes.
5. **Verify the feed and hashes.** Commands:
   ```powershell
   Invoke-WebRequest -UseBasicParsing https://greensidegaming.org/downloads/latest.yml | Select-Object -ExpandProperty Content
   ```
   Confirm `version` equals the tag version and `sha512` matches a locally hashed copy (command in install.md, step 5).
   ```bash
   curl -sSI https://greensidegaming.org/download.html
   ```
   Expected: `HTTP/2 200` (or `HTTP/1.1 200 OK`).
6. **Publish.** Set the GitHub release from draft to published. Confirm `https://greensidegaming.org/download.html` lists the new version.
7. **Post-release diff.** Compare the first-run wording in `web/download.html` and `docs/install.md`. They must match.
8. **Rollback and pulling a bad release.** Explain the three levers:
   - **Feed (the only thing installed apps read).** The updater reads `latest.yml` and `latest-mac.yml` from the feed host. To stop offers of a bad version: copy the last good `latest.yml` and `latest-mac.yml` from `downloads/archive/` over the live files, or delete both to stop update offers entirely. Purge the Cloudflare cache for those two URLs after the edit.
   - **GitHub release.** Set the bad release to **draft** (removes it from public listing) or **pre-release** (hides it from the "latest" pointer). Note: the feed host is authoritative for installed apps; the GitHub flag only changes what GitHub shows publicly.
   - **Hotfix.** Cut the next patch version with the helper and publish. Installed apps do not downgrade automatically, so a rollback must be a forward release that carries the previous code.
   Every release must copy its `latest.yml` and `latest-mac.yml` into `downloads/archive/latest-<version>.yml` and `latest-mac-<version>.yml` before publishing, so rollback has a source.
9. **Checklist summary** for quick use (checkbox list of steps 2 to 7).

Keep under 250 lines. ASCII only.

### Step 5.2: Commit

```powershell
git add docs/release/RELEASING.md
git commit -m "docs(release): release runbook with dry-run, feed rollback and draft handling" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Final verification

### Step 6.1: ASCII check on every touched file

PowerShell 7:

```powershell
Select-String -Path web/download.html,web/download.css,web/download.js,web/download-feed.mjs,web/test/download-feed.test.mjs,docs/install.md,docs/release/RELEASING.md -Pattern '[^\x00-\x7F]'
```

Expected output: no lines. Exit code 1 from `Select-String` with no matches is expected; any printed line is a failure to fix.

Bash alternative:

```bash
LC_ALL=C grep -n '[^ -~\t]' web/download.html web/download.css web/download.js web/download-feed.mjs web/test/download-feed.test.mjs docs/install.md docs/release/RELEASING.md
```

Expected: no output.

### Step 6.2: Test run

```powershell
node --test web/test/download-feed.test.mjs
npm test
```

Expected: the node test shows `# pass 9`, `# fail 0`. `npm test` exits 0 (Jest suite in `orchestrator/test/`, unchanged by this plan). Do not treat exit 0 alone as proof: confirm the summary lines.

### Step 6.3: Link check

Confirm every relative link in `docs/install.md` and `docs/release/RELEASING.md` resolves:

```powershell
Select-String -Path docs/install.md,docs/release/RELEASING.md -Pattern '\]\(([^)]+)\)' -AllMatches | ForEach-Object { $_.Matches.Groups[1].Value }
```

Expected: each relative path exists on disk (`Test-Path` on each), absolute `https://` links are accepted without fetching.

### Step 6.4: Acceptance checklist

- [ ] Task 1 tests green (9 passing).
- [ ] `download.html` has no `innerHTML` usage in `download.js` (`Select-String -Path web/download.js -Pattern 'innerHTML'` returns nothing).
- [ ] `download.html` lists the requirements that match I8 (confirm against `app/electron-builder.json` before merge).
- [ ] `docs/install.md` checksum commands use the SHA-512 base64 form that the feed provides.
- [ ] `RELEASING.md` rollback section covers feed edit, feed delete, GitHub draft and prerelease, and hotfix.
- [ ] Seam table I1 to I8 each has either a verified value or an explicit note in the commit message.
- [ ] No file outside the "Files touched" list was modified (`git status --short` shows only those seven paths plus pre-existing unrelated changes).

### Step 6.5: Final commit check

```powershell
git status --short
git log --oneline -5
```

Expected: the three or four commits from Tasks 1, 2, 4 and 5 are present; the working tree shows no changes to the seven touched files.

Do not push. Push is a separate, owner-approved step (safe-push checklist).

---

## Open items carried to the parent

1. **Hash algorithm (I5).** electron-builder writes SHA-512. The ADR and owner request say SHA-256. Owner must confirm; the page and docs follow SHA-512 until a decision is recorded.
2. **Mac artifact (I3, I4).** The signing plan lists a `.zip` updater artifact. The owner request asks for a `.dmg` download. This plan uses `.dmg` for humans and expects the `.zip` for the updater. Both must be in `latest-mac.yml`.
3. **Helper existence (I6).** `scripts/release-tag.js` does not exist yet. The release-workflow child must create it. Until then, Task 5 commands are documentation only.
4. **Served path (I1, I7).** Page uses absolute paths and the feed base is `https://greensidegaming.org/downloads/`. The s5 serving decision may change the mount point; update the three absolute paths and the meta tag together.
