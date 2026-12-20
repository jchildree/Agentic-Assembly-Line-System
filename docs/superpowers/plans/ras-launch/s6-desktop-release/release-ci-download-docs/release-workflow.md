# Release CI Workflow, Version Helper, and Feed Upload - Implementation Plan

> OVERRIDE (wave 5, owner): no Render, no R2. The update feed is served by the canonical server from RELEASES_DIR on the Raspberry Pi (https://api.greensidegaming.org/releases/). CI cannot reach the Pi: the workflow builds signed artifacts (needs the owner's certs; unsigned must fail closed on tags), validates them with scripts/upload-release.js --dry-run, and attaches them to a draft GitHub Release; document the owner step to publish to the Pi (run scripts/upload-release.js on the Pi against the downloaded release assets, or scp/rsync). Do not add SSH deploy secrets to CI.

Plan ID: s6-desktop-release/release-ci-download-docs/release-workflow
Parent: ADR-0002 (docs/superpowers/adrs/0002-launch-readiness-scope.md), section 6 (Desktop app release)
Size: leaf, ~100k execution tokens
Repo: E:\repos\AALS
Branch: create `feat/s6-release-workflow` from the current feature branch (never work on main).

---

## Goal

Add a tag-triggered desktop release pipeline for the signed Electron app in `app/`:

1. `.github/workflows/release-desktop.yml` builds Windows and macOS installers on `v*` tags (and on
   manual dispatch as a dry run), runs Jest on `app/scripts`, verifies signatures when signing is
   configured, uploads artifacts, mirrors the artifact set to the download host, and creates a
   GitHub release DRAFT with SHA256 checksums.
2. `app/scripts/bump-version.js` plus `npm --prefix app run release:bump` bumps the app version in
   `package.json` and `package-lock.json`, commits only those two files, and creates an annotated tag.
3. `app/scripts/upload-release.js` writes `SHA256SUMS.txt`, validates the artifact set, and uploads it
   to the greensidegaming.org download host (versioned folder always; promote to root on demand).
4. `app/electron-builder.json` publish owner placeholder `YOUR_GITHUB_ORG` is replaced with the real
   GitHub owner (`jchildree`, from `git remote -v`).
5. A short runbook `docs/release/desktop-release.md` documents cut, draft review, promote.
6. A dry-run tag test on a throwaway branch proves the workflow end to end, then cleans up.

Out of scope (owned by other plans, see Seam Contracts): signing and notarization logic
(`app/scripts/build-dist.js`, `app/scripts/verify-signature.js`, signing secrets), the
`write-config` packaging step (`app/scripts/write-config.js`), the download page itself, CI job
`electron-build` in `.github/workflows/ci.yml` (owned by s4), and the Electron runtime updater code.

---

## Preflight Decisions (resolved here, binding for this plan)

These resolve conflicts between the item brief and the sibling plans already written in
`docs/superpowers/plans/ras-launch/s6-desktop-release/`:

- D1 `.github/workflows/release-desktop.yml` is owned by THIS plan. `signing-notarization.md` lists
  the same file in its File Map with a "never publishes a release" workflow. That plan must drop the
  file from its File Map. This plan's workflow is a superset: same build and artifact behavior, plus
  the release job.
- D2 `app/scripts/verify-signature.js` is CREATED by the signing plan (its Task for verify), not by
  this plan. This plan only consumes it through `npm run verify:signature`. The item brief said this
  plan creates it; that is superseded to avoid two owners of codesign logic. If the signing plan has
  not executed when this plan runs, STOP at Task 0 (preflight) and report.
- D3 Jest: `app/` has no Jest dependency. Root `package.json` already has `jest` 29 and the
  `npm test` script. The release job runs the ROOT Jest (`npx jest app/scripts`) after a root
  `npm ci`. Nothing is added to `app/package.json` devDependencies. The gate is scoped to
  `app/scripts` on purpose: `app/electron/*.test.js` belongs to the app-hardening plan and its
  baseline state is not this plan's to gate on. Task 0 records the baseline for `app/electron`.
- D4 Signing mode gating: the signing plan says `REQUIRE_SIGNING=1` on tags. That would fail every
  release until the owner has certificates. This plan sets `REQUIRE_SIGNING` from the repository
  VARIABLE `REQUIRE_SIGNING` (not a secret). Owner sets it to `1` at go-live. Unset means tags
  build unsigned with a warning, which is what the dry run needs.
- D5 Config: this workflow does NOT write `app/build/config.json`. It exports the four config env
  vars (`AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`, `AAL_API_BASE_URL`) to the build step.
  `app/scripts/write-config.js` (app-hardening plan) produces the file, and the `dist:*` scripts run
  it. Auth0 values are fail-closed: a missing Auth0 value fails the build with `ConfigError`.
- D6 Feed: electron-updater keeps the `github` provider (owner `jchildree`, repo
  `Agentic-Assembly-Line-System`), so the updater reads `latest*.yml` from the latest PUBLISHED
  GitHub release. A draft is invisible to the updater; publishing the draft is the promote gate for
  the updater. Separately, `upload-release.js` mirrors the same files to the greensidegaming.org
  download host (`FEED_UPLOAD_URL`) so the download page has stable URLs. Switching the updater to
  the greensidegaming.org generic feed is a one-line `publish` change deferred to the updater child.

---

## File Map (exact)

Create:
- .github/workflows/release-desktop.yml
- app/scripts/bump-version.js
- app/scripts/bump-version.test.js
- app/scripts/upload-release.js
- app/scripts/upload-release.test.js
- docs/release/desktop-release.md

Modify:
- app/package.json (add one script key `release:bump`)
- app/electron-builder.json (replace `publish[0].owner` placeholder only)
- app/.gitignore (add `dist-release/`)

Do NOT touch: `.github/workflows/ci.yml`, `app/scripts/build-dist.js`, `app/scripts/verify-signature.js`,
`app/scripts/write-config.js`, `app/build/*`, `app/electron-builder.json` `mac`/`win`/`nsis` blocks.

---

## Seam Contracts

### Inputs this plan needs

- I1 (signing plan, Tasks for build-dist and verify): root npm scripts in `app/package.json`:
  `dist:win` -> `node scripts/build-dist.js --platform win`, `dist:mac` -> `... --platform mac`,
  `verify:signature` -> `node scripts/verify-signature.js`. Build-dist resolves signing mode from env
  and honours `REQUIRE_SIGNING`. `dist:*` already triggers `publish: never`, so the build never
  publishes.
- I2 (signing plan): secret and variable names (below). Signed-mode resolution rule is copied here
  EXACTLY so the workflow's `signed` output matches build-dist's resolution:
  - mac signed when `CSC_LINK` and `CSC_KEY_PASSWORD` are set AND either
    (`APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) or (`APPLE_ID`,
    `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) are set.
  - win signed when `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TS_ENDPOINT`,
    `AZURE_TS_ACCOUNT`, `AZURE_TS_PROFILE`, `AZURE_PUBLISHER_NAME` are all set.
- I3 (app-hardening plan): `app/scripts/write-config.js` reads env `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`,
  `AUTH0_AUDIENCE`, `AAL_API_BASE_URL` and writes `app/build/config.json`. Exists before this plan
  executes (preflight check).
- I4 (root repo): root `package.json` has `jest` 29 and `package-lock.json` exists at repo root.
- I5 (s4): `ci.yml` is not edited here. No dependency.
- I6 (repo): `gh` CLI authenticated for the owner account, used by the dry-run test only.

### Outputs this plan provides

- O1 Workflow `release-desktop` at `.github/workflows/release-desktop.yml`. Triggers: `push` tags
  `v*`, `workflow_dispatch`. Jobs: `build` (matrix win/mac, uploads artifacts `desktop-win`,
  `desktop-mac`) and `release` (tags only; needs `build`; creates draft release).
- O2 Script `app/scripts/bump-version.js`, npm script `release:bump` in `app/package.json`.
  Usage: `npm --prefix app run release:bump -- 0.1.1` (add `--dry-run`, `--allow-dirty`,
  `--allow-main`, `--no-tag` as needed).
- O3 Script `app/scripts/upload-release.js`. Flags: `--dir <dir> --version <X.Y.Z> [--dry-run]
  [--promote] [--require-mirror]`. Env: `FEED_UPLOAD_URL` (https base, no trailing slash needed),
  `FEED_UPLOAD_TOKEN` (bearer token). Writes `<dir>/SHA256SUMS.txt`.
- O4 Feed layout (download page consumes these URLs):
  - Versioned: `${FEED_UPLOAD_URL}/<version>/<file>` for every file in the artifact set
    (installers `.exe`, `.dmg`, `-mac.zip`, `.blockmap` files, `latest.yml`, `latest-mac.yml`,
    `SHA256SUMS.txt`).
  - Promoted (root, "latest" links): `${FEED_UPLOAD_URL}/<file>` for the same set, written only by
    `--promote`.
  - Installer file names are the electron-builder defaults and must not be renamed:
    `Agentic Assembly Line Setup <version>.exe`, `Agentic Assembly Line-<version>.dmg`,
    `Agentic Assembly Line-<version>-mac.zip`.
- O5 GitHub draft release `v<version>` with all artifact files and `SHA256SUMS.txt`, body with the
  checksum block. Owner publishes the draft manually; publishing it is what the updater sees.
- O6 Runbook `docs/release/desktop-release.md`.
- O7 `app/electron-builder.json` `publish[0].owner` = `jchildree`, `repo` unchanged.

### Owner actions (non-automatable; this plan documents them, does not perform them)

Repository SECRETS (names must match exactly):
- Auth0 and API (required for every build): `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`,
  `AAL_API_BASE_URL` (optional; config default applies when absent).
- Signing (optional until go-live): `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`,
  `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `APPLE_TEAM_ID`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
  `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`.
- Azure config values that signing plan lists as variables may also be stored as secrets; the
  workflow reads them from `secrets.*`, so store them as secrets (simpler, no behavior change):
  `AZURE_TS_ENDPOINT`, `AZURE_TS_ACCOUNT`, `AZURE_TS_PROFILE`, `AZURE_PUBLISHER_NAME`.
- Feed mirror (optional until go-live): `FEED_UPLOAD_URL`, `FEED_UPLOAD_TOKEN`.

Repository VARIABLES:
- `REQUIRE_SIGNING` (set to `1` at go-live; unset means unsigned fallback allowed).
- `REQUIRE_FEED_UPLOAD` (set to `1` when the download host is live; unset means mirror is optional).

---

## Task 0: Preflight

**Files:** none modified.

- [ ] **Step 1: Confirm branch and clean-enough tree**

Run (PowerShell 7):

```powershell
Set-Location E:\repos\AALS
git branch --show-current
git status --short
```

Expected: current branch is not `main` or `master`. Pre-existing modifications (for example
`.claude/settings.json`) are acceptable; this plan never stages them.

- [ ] **Step 2: Create the feature branch**

```powershell
git switch -c feat/s6-release-workflow
```

Expected: `Switched to a new branch 'feat/s6-release-workflow'`.

- [ ] **Step 3: Confirm sibling outputs exist (stop if any is missing)**

```powershell
Test-Path E:\repos\AALS\app\scripts\build-dist.js
Test-Path E:\repos\AALS\app\scripts\verify-signature.js
Test-Path E:\repos\AALS\app\scripts\write-config.js
Test-Path E:\repos\AALS\package-lock.json
(Get-Content E:\repos\AALS\app\package.json -Raw) -match '"dist:win"'
(Get-Content E:\repos\AALS\app\package.json -Raw) -match '"verify:signature"'
```

Expected: all four `Test-Path` lines print `True`; both regex lines print `True`.
If any line prints `False`, STOP. The signing plan (build-dist, verify-signature, scripts) or the
app-hardening plan (write-config) has not executed. Report which one and do not continue.

- [ ] **Step 4: Record Jest baseline for the scripts gate and for app/electron**

```powershell
npm ci
npx jest app/scripts --passWithNoTests
npx jest app/electron
```

Expected: `npm ci` exits 0. `npx jest app/scripts --passWithNoTests` exits 0 (its tests come from the
signing plan, if present; zero tests is acceptable only if the signing plan has not yet added any).
`npx jest app/electron` may fail if the app-hardening plan has not executed; record the failure
count in the commit message body of Task 7. It is NOT a blocker for this plan (decision D3).

- [ ] **Step 5: Confirm gh CLI and secret names (names only, never values)**

```powershell
gh auth status
gh secret list --repo jchildree/Agentic-Assembly-Line-System
gh variable list --repo jchildree/Agentic-Assembly-Line-System
```

Expected: `Logged in to github.com`. Secret list shows at least `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`,
`AUTH0_AUDIENCE`. If they are missing, the dry-run in Task 6 will fail at the config step; the owner
must add them first. Do not print secret values.

---

## Task 1: Version bump helper (TDD)

**Files:**
- Create: `app/scripts/bump-version.test.js`
- Create: `app/scripts/bump-version.js`
- Modify: `app/package.json`

- [ ] **Step 1: Write the failing test**

Create `E:\repos\AALS\app\scripts\bump-version.test.js` with exactly this content:

```js
'use strict';
const { validateVersion, parseArgs, planBump } = require('./bump-version');

const pkgText = `${JSON.stringify({ name: 'ourobores', version: '0.1.0', main: 'main.js' }, null, 2)}\n`;
const lockText = `${JSON.stringify({
  name: 'ourobores',
  version: '0.1.0',
  lockfileVersion: 3,
  packages: {
    '': { name: 'ourobores', version: '0.1.0' },
    'node_modules/x': { version: '1.0.0' },
  },
}, null, 2)}\n`;

describe('validateVersion', () => {
  test.each(['0.1.1', '1.0.0', '0.1.1-rc.1'])('accepts %s', (v) => {
    expect(validateVersion(v)).toBe(v);
  });

  test.each(['1.2', 'v1.2.3', '01.2.3', '1.2.3-', '1.2.3+build'])('rejects %s', (v) => {
    expect(() => validateVersion(v)).toThrow(/invalid version/);
  });
});

describe('parseArgs', () => {
  test('reads the version and flags', () => {
    expect(parseArgs(['0.2.0', '--dry-run', '--no-tag'])).toEqual({
      version: '0.2.0',
      dryRun: true,
      allowDirty: false,
      allowMain: false,
      noTag: true,
    });
  });

  test('requires a version', () => {
    expect(() => parseArgs(['--dry-run'])).toThrow(/usage/);
  });

  test('rejects unknown flags', () => {
    expect(() => parseArgs(['0.2.0', '--force'])).toThrow(/unknown flag --force/);
  });
});

describe('planBump', () => {
  test('rewrites package.json and both lock root versions, nothing else', () => {
    const out = planBump({ pkgText, lockText, version: '0.2.0' });
    expect(out.oldVersion).toBe('0.1.0');
    const pkg = JSON.parse(out.pkgText);
    expect(pkg.version).toBe('0.2.0');
    expect(pkg.main).toBe('main.js');
    const lock = JSON.parse(out.lockText);
    expect(lock.version).toBe('0.2.0');
    expect(lock.packages[''].version).toBe('0.2.0');
    expect(lock.packages['node_modules/x'].version).toBe('1.0.0');
  });

  test('throws on an invalid version', () => {
    expect(() => planBump({ pkgText, lockText, version: 'v9' })).toThrow(/invalid version/);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

```powershell
npx jest app/scripts/bump-version.test.js
```

Expected: FAIL with `Cannot find module './bump-version'`.

- [ ] **Step 3: Implement the helper**

Create `E:\repos\AALS\app\scripts\bump-version.js` with exactly this content:

```js
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const USAGE = 'usage: npm --prefix app run release:bump -- <X.Y.Z[-pre]> [--dry-run] [--allow-dirty] [--allow-main] [--no-tag]';

function validateVersion(version) {
  if (!SEMVER.test(version)) {
    throw new Error(`invalid version "${version}" (expected X.Y.Z or X.Y.Z-prerelease)`);
  }
  return version;
}

function parseArgs(argv) {
  const out = { version: null, dryRun: false, allowDirty: false, allowMain: false, noTag: false };
  for (const arg of argv) {
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--allow-dirty') out.allowDirty = true;
    else if (arg === '--allow-main') out.allowMain = true;
    else if (arg === '--no-tag') out.noTag = true;
    else if (arg.startsWith('--')) throw new Error(`unknown flag ${arg}`);
    else if (out.version === null) out.version = arg;
    else throw new Error(`unexpected argument ${arg}`);
  }
  if (out.version === null) throw new Error(USAGE);
  validateVersion(out.version);
  return out;
}

function planBump({ pkgText, lockText, version }) {
  validateVersion(version);
  const pkg = JSON.parse(pkgText);
  const lock = JSON.parse(lockText);
  const oldVersion = pkg.version;
  pkg.version = version;
  lock.version = version;
  if (lock.packages && lock.packages['']) lock.packages[''].version = version;
  return {
    oldVersion,
    pkgText: `${JSON.stringify(pkg, null, 2)}\n`,
    lockText: `${JSON.stringify(lock, null, 2)}\n`,
  };
}

function git(args) {
  return execFileSync('git', args, { cwd: APP_DIR, encoding: 'utf8' }).trim();
}

function tagExists(tag) {
  try {
    git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`]);
    return true;
  } catch {
    return false;
  }
}

function run(argv) {
  const opts = parseArgs(argv);
  const tag = `v${opts.version}`;
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!opts.allowMain && (branch === 'main' || branch === 'master')) {
    throw new Error(`refusing to bump on ${branch}; create a feature branch or pass --allow-main`);
  }
  if (!opts.allowDirty && git(['status', '--porcelain']) !== '') {
    throw new Error('working tree is dirty; commit or stash first, or pass --allow-dirty');
  }
  if (!opts.noTag && tagExists(tag)) throw new Error(`tag ${tag} already exists`);

  const pkgPath = path.join(APP_DIR, 'package.json');
  const lockPath = path.join(APP_DIR, 'package-lock.json');
  const plan = planBump({
    pkgText: fs.readFileSync(pkgPath, 'utf8'),
    lockText: fs.readFileSync(lockPath, 'utf8'),
    version: opts.version,
  });
  if (plan.oldVersion === opts.version) throw new Error(`app is already at version ${opts.version}`);

  console.log(`${plan.oldVersion} -> ${opts.version} on branch ${branch}`);
  if (opts.dryRun) {
    console.log('dry run: no files changed, no commit, no tag');
    return;
  }

  fs.writeFileSync(pkgPath, plan.pkgText);
  fs.writeFileSync(lockPath, plan.lockText);
  git(['add', 'package.json', 'package-lock.json']);
  git(['commit', '-m', `chore(release): ${tag}`, '--', 'package.json', 'package-lock.json']);
  if (!opts.noTag) {
    git(['tag', '-a', tag, '-m', `Agentic Assembly Line ${tag}`]);
    console.log(`committed and tagged ${tag}`);
    console.log(`next: git push origin ${branch} ${tag}`);
  } else {
    console.log('committed (no tag)');
    console.log(`next: git push origin ${branch}`);
  }
}

module.exports = { validateVersion, parseArgs, planBump, run };

if (require.main === module) {
  try {
    run(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
```

- [ ] **Step 4: Run the test and confirm it passes**

```powershell
npx jest app/scripts/bump-version.test.js
```

Expected: `Tests: 13 passed, 13 total` (3 accept + 5 reject from `validateVersion`, 3 from
`parseArgs`, 2 from `planBump`).

- [ ] **Step 5: Add the npm script**

In `E:\repos\AALS\app\package.json`, inside the `"scripts"` object, add this line directly after the
`"build:electron"` entry (keep the comma discipline valid JSON, UTF-8 without BOM):

```json
    "release:bump": "node scripts/bump-version.js"
```

Then validate:

```powershell
node -e "JSON.parse(require('fs').readFileSync('E:/repos/AALS/app/package.json','utf8')); console.log('json ok')"
npm --prefix app run release:bump -- 0.1.1 --dry-run --allow-dirty
```

Expected: `json ok`. The dry run prints `0.1.0 -> 0.1.1 on branch feat/s6-release-workflow` and
`dry run: no files changed, no commit, no tag`. `git status --short app/` shows no change to
`app/package.json` or `app/package-lock.json` caused by the dry run.

- [ ] **Step 6: Commit**

```powershell
git add app/scripts/bump-version.js app/scripts/bump-version.test.js app/package.json
git commit -m "feat(app): add release version bump helper" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Feed upload and checksum script (TDD)

**Files:**
- Create: `app/scripts/upload-release.test.js`
- Create: `app/scripts/upload-release.js`

- [ ] **Step 1: Write the failing test**

Create `E:\repos\AALS\app\scripts\upload-release.test.js` with exactly this content:

```js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseArgs,
  collectArtifacts,
  sha256File,
  writeChecksums,
  buildTargets,
  uploadFile,
  main,
} = require('./upload-release');

function makeDist(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-release-'));
  for (const name of files) fs.writeFileSync(path.join(dir, name), `content of ${name}`);
  return dir;
}

const FULL_SET = [
  'Agentic Assembly Line Setup 0.1.1.exe',
  'Agentic Assembly Line Setup 0.1.1.exe.blockmap',
  'latest.yml',
  'Agentic Assembly Line-0.1.1.dmg',
  'Agentic Assembly Line-0.1.1-mac.zip',
  'latest-mac.yml',
];

describe('parseArgs', () => {
  test('parses dir, version and flags', () => {
    expect(parseArgs(['--dir', 'd', '--version', '0.1.1', '--dry-run', '--require-mirror'])).toEqual({
      dir: 'd',
      version: '0.1.1',
      dryRun: true,
      promote: false,
      requireMirror: true,
    });
  });

  test('rejects a missing version and a bad version', () => {
    expect(() => parseArgs(['--dir', 'd'])).toThrow(/usage/);
    expect(() => parseArgs(['--dir', 'd', '--version', 'v0.1.1'])).toThrow(/invalid version/);
  });
});

describe('collectArtifacts', () => {
  test('accepts the full win and mac set and excludes SHA256SUMS.txt', () => {
    const dir = makeDist([...FULL_SET, 'SHA256SUMS.txt']);
    expect(collectArtifacts(dir)).toEqual([...FULL_SET].sort());
  });

  test('fails when there is no installer', () => {
    const dir = makeDist(['latest.yml']);
    expect(() => collectArtifacts(dir)).toThrow(/no installers/);
  });

  test('fails when an installer has no matching latest metadata', () => {
    const dir = makeDist(['Agentic Assembly Line Setup 0.1.1.exe']);
    expect(() => collectArtifacts(dir)).toThrow(/latest\.yml/);
    const mac = makeDist(['Agentic Assembly Line-0.1.1.dmg', 'latest.yml']);
    expect(() => collectArtifacts(mac)).toThrow(/latest-mac\.yml/);
  });
});

describe('sha256File and writeChecksums', () => {
  test('sha256 of "abc" matches the NIST vector', () => {
    const dir = makeDist([]);
    const file = path.join(dir, 'abc.txt');
    fs.writeFileSync(file, 'abc');
    expect(sha256File(file)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('writes sha256sum-compatible lines sorted by name', () => {
    const dir = makeDist(['b.txt', 'a.txt']);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'abc');
    fs.writeFileSync(path.join(dir, 'b.txt'), '');
    const text = writeChecksums(dir, ['b.txt', 'a.txt']);
    expect(text).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.txt\n' +
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  b.txt\n',
    );
    expect(fs.readFileSync(path.join(dir, 'SHA256SUMS.txt'), 'utf8')).toBe(text);
  });
});

describe('buildTargets', () => {
  const names = ['latest.yml', 'Agentic Assembly Line-0.1.1.dmg', 'SHA256SUMS.txt'];

  test('versioned targets live under the version folder', () => {
    const t = buildTargets({ baseUrl: 'https://dl.example.org/desktop/', version: '0.1.1', names, promote: false });
    expect(t[0]).toEqual({ file: 'latest.yml', url: 'https://dl.example.org/desktop/0.1.1/latest.yml' });
    expect(t[1].url).toBe('https://dl.example.org/desktop/0.1.1/Agentic%20Assembly%20Line-0.1.1.dmg');
    expect(t).toHaveLength(3);
  });

  test('promote targets sit at the feed root', () => {
    const t = buildTargets({ baseUrl: 'https://dl.example.org/desktop', version: '0.1.1', names, promote: true });
    expect(t.map((x) => x.url)).toEqual([
      'https://dl.example.org/desktop/latest.yml',
      'https://dl.example.org/desktop/Agentic%20Assembly%20Line-0.1.1.dmg',
      'https://dl.example.org/desktop/SHA256SUMS.txt',
    ]);
  });
});

describe('uploadFile', () => {
  test('sends a bearer-authenticated PUT with the file bytes', async () => {
    const dir = makeDist(['latest.yml']);
    const seen = [];
    const fakeFetch = async (url, init) => {
      seen.push({ url, init });
      return { ok: true, status: 201 };
    };
    const status = await uploadFile({
      url: 'https://dl.example.org/x/latest.yml',
      token: 'tok-123',
      filePath: path.join(dir, 'latest.yml'),
      fetchImpl: fakeFetch,
    });
    expect(status).toBe(201);
    expect(seen[0].init.method).toBe('PUT');
    expect(seen[0].init.headers.Authorization).toBe('Bearer tok-123');
    expect(Buffer.from(seen[0].init.body).toString('utf8')).toBe('content of latest.yml');
  });

  test('throws on a non-2xx response without echoing the token', async () => {
    const dir = makeDist(['latest.yml']);
    const fakeFetch = async () => ({ ok: false, status: 403 });
    const err = await uploadFile({
      url: 'https://dl.example.org/x/latest.yml',
      token: 'tok-secret',
      filePath: path.join(dir, 'latest.yml'),
      fetchImpl: fakeFetch,
    }).catch((e) => e);
    expect(err.message).toMatch(/HTTP 403/);
    expect(err.message).not.toMatch(/tok-secret/);
  });
});

describe('main', () => {
  test('dry run writes checksums and prints targets without network', async () => {
    const dir = makeDist(FULL_SET);
    const lines = [];
    const fakeFetch = async () => {
      throw new Error('network must not be used in dry run');
    };
    await main(
      ['--dir', dir, '--version', '0.1.1', '--dry-run'],
      { FEED_UPLOAD_URL: 'https://dl.example.org/desktop', FEED_UPLOAD_TOKEN: 't' },
      fakeFetch,
      (msg) => lines.push(msg),
    );
    expect(fs.existsSync(path.join(dir, 'SHA256SUMS.txt'))).toBe(true);
    expect(lines.some((l) => l.includes('https://dl.example.org/desktop/0.1.1/latest.yml'))).toBe(true);
  });

  test('skips the mirror with a notice when FEED_UPLOAD_URL is unset', async () => {
    const dir = makeDist(FULL_SET);
    const lines = [];
    await main(['--dir', dir, '--version', '0.1.1'], {}, async () => {
      throw new Error('must not upload');
    }, (msg) => lines.push(msg));
    expect(lines.join('\n')).toMatch(/mirror skipped/);
  });

  test('throws when mirror is required but unset', async () => {
    const dir = makeDist(FULL_SET);
    await expect(
      main(['--dir', dir, '--version', '0.1.1', '--require-mirror'], {}, async () => {}, () => {}),
    ).rejects.toThrow(/FEED_UPLOAD_URL/);
  });

  test('rejects a non-https feed URL that is not localhost', async () => {
    const dir = makeDist(FULL_SET);
    await expect(
      main(['--dir', dir, '--version', '0.1.1'], { FEED_UPLOAD_URL: 'http://dl.example.org', FEED_UPLOAD_TOKEN: 't' }, async () => {}, () => {}),
    ).rejects.toThrow(/https/);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

```powershell
npx jest app/scripts/upload-release.test.js
```

Expected: FAIL with `Cannot find module './upload-release'`.

- [ ] **Step 3: Implement the script**

Create `E:\repos\AALS\app\scripts\upload-release.js` with exactly this content:

```js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const INSTALLER_RE = /\.(exe|dmg|zip)$/;
const USAGE = 'usage: node scripts/upload-release.js --dir <dir> --version <X.Y.Z> [--dry-run] [--promote] [--require-mirror]';
const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];

function parseArgs(argv) {
  const out = { dir: null, version: null, dryRun: false, promote: false, requireMirror: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir') out.dir = argv[++i];
    else if (arg === '--version') out.version = argv[++i];
    else if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--promote') out.promote = true;
    else if (arg === '--require-mirror') out.requireMirror = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!out.dir || !out.version) throw new Error(USAGE);
  if (!VERSION_RE.test(out.version)) throw new Error(`invalid version ${out.version}`);
  return out;
}

function collectArtifacts(dir) {
  const names = fs
    .readdirSync(dir)
    .filter((n) => fs.statSync(path.join(dir, n)).isFile())
    .filter((n) => n !== 'SHA256SUMS.txt')
    .sort();
  if (!names.some((n) => INSTALLER_RE.test(n))) throw new Error(`no installers (.exe/.dmg/.zip) in ${dir}`);
  if (names.some((n) => n.endsWith('.exe')) && !names.includes('latest.yml')) {
    throw new Error('windows installer present but latest.yml is missing');
  }
  if (names.some((n) => /\.(dmg|zip)$/.test(n)) && !names.includes('latest-mac.yml')) {
    throw new Error('mac installer present but latest-mac.yml is missing');
  }
  return names;
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function writeChecksums(dir, names) {
  const text = names
    .slice()
    .sort()
    .map((n) => `${sha256File(path.join(dir, n))}  ${n}\n`)
    .join('');
  fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), text);
  return text;
}

function buildTargets({ baseUrl, version, names, promote }) {
  const base = baseUrl.replace(/\/+$/, '');
  const prefix = promote ? base : `${base}/${version}`;
  return names.map((file) => ({ file, url: `${prefix}/${encodeURIComponent(file)}` }));
}

function checkFeedUrl(baseUrl) {
  const u = new URL(baseUrl);
  if (u.protocol !== 'https:' && !LOCAL_HOSTS.includes(u.hostname)) {
    throw new Error('FEED_UPLOAD_URL must use https');
  }
}

async function uploadFile({ url, token, filePath, fetchImpl = fetch }) {
  const body = fs.readFileSync(filePath);
  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
    },
    body,
  });
  if (!res.ok) throw new Error(`upload failed for ${path.basename(filePath)}: HTTP ${res.status}`);
  return res.status;
}

async function main(argv, env = process.env, fetchImpl = fetch, log = console.log) {
  const opts = parseArgs(argv);
  const names = collectArtifacts(opts.dir);
  writeChecksums(opts.dir, names);
  const all = [...names, 'SHA256SUMS.txt'];

  const baseUrl = env.FEED_UPLOAD_URL;
  const token = env.FEED_UPLOAD_TOKEN;
  if (!baseUrl || !token) {
    if (opts.requireMirror) throw new Error('FEED_UPLOAD_URL and FEED_UPLOAD_TOKEN are required (--require-mirror)');
    log('mirror skipped: FEED_UPLOAD_URL or FEED_UPLOAD_TOKEN not set; SHA256SUMS.txt written locally');
    return { uploaded: 0 };
  }
  checkFeedUrl(baseUrl);

  const targets = buildTargets({ baseUrl, version: opts.version, names: all, promote: opts.promote });
  if (opts.dryRun) {
    for (const t of targets) log(`would upload ${t.file} -> ${t.url}`);
    return { uploaded: 0 };
  }
  for (const t of targets) {
    await uploadFile({ url: t.url, token, filePath: path.join(opts.dir, t.file), fetchImpl });
    log(`uploaded ${t.file}`);
  }
  return { uploaded: targets.length };
}

module.exports = { parseArgs, collectArtifacts, sha256File, writeChecksums, buildTargets, uploadFile, main };

if (require.main === module) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
```

Note on the test expectations: `main` in the dry-run test must print targets for the versioned
path; `buildTargets` is called with `names: all` (which includes `SHA256SUMS.txt`), so the dry run
prints one line per artifact including the checksum file.

- [ ] **Step 4: Run the test and confirm it passes**

```powershell
npx jest app/scripts/upload-release.test.js
```

Expected: all tests pass, `0 failed`. If the NIST sha256 expectation for `b.txt` (empty file,
`e3b0c442...b855`) fails, the test file itself is wrong: the empty-string SHA-256 is
`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`; fix only the expectation.

- [ ] **Step 5: Commit**

```powershell
git add app/scripts/upload-release.js app/scripts/upload-release.test.js
git commit -m "feat(app): add release artifact checksums and feed mirror upload" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Publish owner and dist ignore

**Files:**
- Modify: `app/electron-builder.json`
- Modify: `app/.gitignore`

- [ ] **Step 1: Replace the placeholder owner**

In `E:\repos\AALS\app\electron-builder.json`, replace exactly this text:

```
      "owner": "YOUR_GITHUB_ORG",
```

with:

```
      "owner": "jchildree",
```

The `repo` value `Agentic-Assembly-Line-System` stays unchanged (it matches `git remote -v`).

- [ ] **Step 2: Ignore the downloaded release staging folder**

Append one line to `E:\repos\AALS\app\.gitignore` (current content is `node_modules/`, `dist/`):

```
dist-release/
```

- [ ] **Step 3: Verify**

```powershell
node -e "const c=JSON.parse(require('fs').readFileSync('E:/repos/AALS/app/electron-builder.json','utf8')); console.log(c.publish[0].owner, c.publish[0].repo)"
Select-String -Path E:\repos\AALS\app\electron-builder.json -Pattern 'YOUR_GITHUB_ORG'
```

Expected: first command prints `jchildree Agentic-Assembly-Line-System`. Second command prints no
matches (exit code 1 from Select-String is the expected success signal here).

- [ ] **Step 4: Commit**

```powershell
git add app/electron-builder.json app/.gitignore
git commit -m "fix(app): set electron-builder publish owner and ignore release staging" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Release workflow

**Files:**
- Create: `.github/workflows/release-desktop.yml`

- [ ] **Step 1: Write the workflow**

Create `E:\repos\AALS\.github\workflows\release-desktop.yml` with exactly this content:

```yaml
name: release-desktop

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: release-desktop-${{ github.ref }}
  cancel-in-progress: false

defaults:
  run:
    shell: bash

jobs:
  build:
    name: Build ${{ matrix.platform }}
    runs-on: ${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: windows-latest
            platform: win
          - os: macos-latest
            platform: mac
    env:
      REQUIRE_SIGNING: ${{ vars.REQUIRE_SIGNING }}
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
          cache-dependency-path: |
            package-lock.json
            app/package-lock.json

      - name: Install root dependencies (Jest)
        run: npm ci

      - name: Install app dependencies
        working-directory: app
        run: npm ci

      - name: Unit tests (release gate)
        run: npx jest app/scripts
        env:
          GEMINI_API_KEY: ''
          ANTHROPIC_API_KEY: ''
          OPENAI_API_KEY: ''

      - name: Check tag matches app version
        if: startsWith(github.ref, 'refs/tags/v')
        run: |
          tag="${GITHUB_REF_NAME#v}"
          pkg="$(node -p "require('./app/package.json').version")"
          if [ "$tag" != "$pkg" ]; then
            echo "tag v$tag does not match app/package.json version $pkg" >&2
            exit 1
          fi

      - name: Resolve signing mode
        id: mode
        env:
          PLATFORM: ${{ matrix.platform }}
          CSC_LINK: ${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}
          APPLE_API_KEY_P8: ${{ secrets.APPLE_API_KEY_P8 }}
          APPLE_API_KEY_ID: ${{ secrets.APPLE_API_KEY_ID }}
          APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
          APPLE_ID: ${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
          AZURE_TENANT_ID: ${{ secrets.AZURE_TENANT_ID }}
          AZURE_CLIENT_ID: ${{ secrets.AZURE_CLIENT_ID }}
          AZURE_CLIENT_SECRET: ${{ secrets.AZURE_CLIENT_SECRET }}
          AZURE_TS_ENDPOINT: ${{ secrets.AZURE_TS_ENDPOINT }}
          AZURE_TS_ACCOUNT: ${{ secrets.AZURE_TS_ACCOUNT }}
          AZURE_TS_PROFILE: ${{ secrets.AZURE_TS_PROFILE }}
          AZURE_PUBLISHER_NAME: ${{ secrets.AZURE_PUBLISHER_NAME }}
        run: |
          all_set() { for v in "$@"; do [ -n "${!v}" ] || return 1; done; return 0; }
          signed=false
          if [ "$PLATFORM" = "mac" ]; then
            if all_set CSC_LINK CSC_KEY_PASSWORD && { all_set APPLE_API_KEY_P8 APPLE_API_KEY_ID APPLE_API_ISSUER || all_set APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID; }; then
              signed=true
            fi
          else
            if all_set AZURE_TENANT_ID AZURE_CLIENT_ID AZURE_CLIENT_SECRET AZURE_TS_ENDPOINT AZURE_TS_ACCOUNT AZURE_TS_PROFILE AZURE_PUBLISHER_NAME; then
              signed=true
            fi
          fi
          echo "signed=$signed" >> "$GITHUB_OUTPUT"
          if [ "$signed" = "false" ]; then
            echo "::warning::$PLATFORM build will be UNSIGNED (signing secrets incomplete)"
          fi

      - name: Stage Apple API key (mac only)
        if: matrix.platform == 'mac'
        env:
          APPLE_API_KEY_P8: ${{ secrets.APPLE_API_KEY_P8 }}
        run: |
          if [ -z "$APPLE_API_KEY_P8" ]; then exit 0; fi
          mkdir -p "$HOME/.private_keys"
          printf '%s' "$APPLE_API_KEY_P8" | base64 --decode > "$HOME/.private_keys/AuthKey.p8"
          echo "APPLE_API_KEY=$HOME/.private_keys/AuthKey.p8" >> "$GITHUB_ENV"

      - name: Build installers
        working-directory: app
        env:
          REQUIRE_SIGNING: ${{ vars.REQUIRE_SIGNING }}
          AUTH0_DOMAIN: ${{ secrets.AUTH0_DOMAIN }}
          AUTH0_CLIENT_ID: ${{ secrets.AUTH0_CLIENT_ID }}
          AUTH0_AUDIENCE: ${{ secrets.AUTH0_AUDIENCE }}
          AAL_API_BASE_URL: ${{ secrets.AAL_API_BASE_URL }}
          CSC_LINK: ${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}
          APPLE_API_KEY_ID: ${{ secrets.APPLE_API_KEY_ID }}
          APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
          APPLE_ID: ${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
          AZURE_TENANT_ID: ${{ secrets.AZURE_TENANT_ID }}
          AZURE_CLIENT_ID: ${{ secrets.AZURE_CLIENT_ID }}
          AZURE_CLIENT_SECRET: ${{ secrets.AZURE_CLIENT_SECRET }}
          AZURE_TS_ENDPOINT: ${{ secrets.AZURE_TS_ENDPOINT }}
          AZURE_TS_ACCOUNT: ${{ secrets.AZURE_TS_ACCOUNT }}
          AZURE_TS_PROFILE: ${{ secrets.AZURE_TS_PROFILE }}
          AZURE_PUBLISHER_NAME: ${{ secrets.AZURE_PUBLISHER_NAME }}
        run: npm run dist:${{ matrix.platform }}

      - name: Verify signatures
        if: steps.mode.outputs.signed == 'true'
        working-directory: app
        run: npm run verify:signature

      - name: Upload installers and metadata
        uses: actions/upload-artifact@v4
        with:
          name: desktop-${{ matrix.platform }}
          if-no-files-found: error
          retention-days: 14
          path: |
            app/dist/*.exe
            app/dist/*.dmg
            app/dist/*.zip
            app/dist/*.blockmap
            app/dist/latest.yml
            app/dist/latest-mac.yml

  release:
    name: Draft GitHub release
    needs: build
    if: startsWith(github.ref, 'refs/tags/v')
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Download installers
        uses: actions/download-artifact@v4
        with:
          pattern: desktop-*
          merge-multiple: true
          path: app/dist-release

      - name: Checksums and feed mirror
        env:
          FEED_UPLOAD_URL: ${{ secrets.FEED_UPLOAD_URL }}
          FEED_UPLOAD_TOKEN: ${{ secrets.FEED_UPLOAD_TOKEN }}
          REQUIRE_FEED_UPLOAD: ${{ vars.REQUIRE_FEED_UPLOAD }}
        run: |
          flags=()
          if [ -n "$REQUIRE_FEED_UPLOAD" ]; then flags+=(--require-mirror); fi
          node app/scripts/upload-release.js --dir app/dist-release --version "${GITHUB_REF_NAME#v}" "${flags[@]}"

      - name: Create draft release
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          notes="$RUNNER_TEMP/release-notes.md"
          {
            echo "Desktop build for $GITHUB_REF_NAME."
            echo
            echo "Publish this draft to make it visible to the desktop updater."
            echo
            echo "## SHA256 checksums"
            echo
            echo '```'
            cat app/dist-release/SHA256SUMS.txt
            echo '```'
          } > "$notes"
          gh release create "$GITHUB_REF_NAME" app/dist-release/* \
            --draft \
            --verify-tag \
            --title "Agentic Assembly Line $GITHUB_REF_NAME" \
            --notes-file "$notes"
```

Design notes that are load-bearing:
- The `release` job only runs for tags. A `workflow_dispatch` run builds, tests, verifies, and
  uploads artifacts, and stops there. This is the dry run that needs no release.
- The `Stage Apple API key` step uses `$HOME`, never `$RUNNER_TEMP`, because `RUNNER_TEMP` is a
  Windows-style path on Git Bash. The step runs only on the mac runner and exits early when the
  secret is empty. Secrets are never referenced in a step-level `if:`.
- The `signed` output replicates signing plan rules (see I2). The `if:` on `Verify signatures`
  depends on it, so an unsigned build never runs `verify-signature.js`.

- [ ] **Step 2: Check the workflow for forbidden `if:` expressions**

The workflow must not reference `env.` or `secrets.` inside any `if:`. Run:


```powershell
Select-String -Path E:\repos\AALS\.github\workflows\release-desktop.yml -Pattern "if: .*env\."
```

Expected: no output.

- [ ] **Step 3: Validate the YAML and lint with actionlint**

Local actionlint through Docker (Docker Desktop must be running; this is PowerShell syntax, so the
`/repo` path is not rewritten):

```powershell
docker run --rm -v "E:/repos/AALS:/repo" -w /repo rhysd/actionlint:1.7.7 -color .github/workflows/release-desktop.yml
```

Expected: no output and exit code 0. Then confirm the exit code:

```powershell
$LASTEXITCODE
```

Expected: `0`. If the Docker daemon is not running, the command fails before lint; start Docker Desktop
and rerun. Do not treat a failed docker call as a pass.

Also confirm the existing workflows still parse (the same action run on the whole directory):

```powershell
docker run --rm -v "E:/repos/AALS:/repo" -w /repo rhysd/actionlint:1.7.7 -color
```

Expected: exit code 0 for the whole `.github/workflows` directory. A pre-existing finding in an
unrelated workflow is recorded in the commit body, not fixed here.

- [ ] **Step 4: Commit**

```powershell
git add .github/workflows/release-desktop.yml
git commit -m "ci(release): add tag-triggered desktop release workflow" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Release runbook

**Files:**
- Create: `docs/release/desktop-release.md`

- [ ] **Step 1: Write the runbook**

Create `E:\repos\AALS\docs\release\desktop-release.md` with exactly this content:

````markdown
# Desktop Release Runbook

Scope: cutting a desktop release of the Electron app in `app/` through the `release-desktop`
GitHub Actions workflow. Signing certificate acquisition is in `docs/release/signing.md`.

## 1. Cut a version

From a feature branch (never main), with a clean working tree:

```powershell
npm --prefix app run release:bump -- 0.1.1 --dry-run
npm --prefix app run release:bump -- 0.1.1
git push origin <branch> v0.1.1
```

The bump commits only `app/package.json` and `app/package-lock.json`, then creates the annotated
tag `v0.1.1`. The tag push starts the `release-desktop` workflow.

## 2. Review the draft

When the workflow finishes, a draft release `v0.1.1` exists on GitHub with the installers,
`latest.yml`, `latest-mac.yml`, blockmaps, and `SHA256SUMS.txt`. Check the checksums against the
downloaded files:

```powershell
gh release download v0.1.1 --dir "$env:TEMP\aal-v0.1.1"
Get-FileHash -Algorithm SHA256 "$env:TEMP\aal-v0.1.1\*.exe"
```

Expected: each hash matches its line in `SHA256SUMS.txt`.

## 3. Publish (updater gate)

```powershell
gh release edit v0.1.1 --draft=false
```

The desktop updater reads `latest*.yml` from the latest published GitHub release. Publishing the
draft is the only step that makes the update visible to installed apps.

## 4. Promote the download host (optional, download page)

The versioned folder on the download host is written at workflow time. The root "latest" links are
written only on demand, after publishing:

```powershell
$env:FEED_UPLOAD_URL = "https://greensidegaming.org/downloads/desktop"
$env:FEED_UPLOAD_TOKEN = "<token from the owner password manager>"
node app/scripts/upload-release.js --dir "$env:TEMP\aal-v0.1.1" --version 0.1.1 --promote
```

Expected: one `uploaded <file>` line per artifact. The download page links point at
`https://greensidegaming.org/downloads/desktop/latest.yml` and the root installer names.

## 5. Unsigned builds

If `REQUIRE_SIGNING` is unset, tag builds are unsigned with a warning in the build log. Do not
promote or publish an unsigned build to customers. Set the repository variable `REQUIRE_SIGNING`
to `1` once signing secrets are in place; unsigned builds then fail.

## 6. Recover a failed release

Delete the draft and the tag, fix the cause, and re-tag:

```powershell
gh release delete v0.1.1 --yes --cleanup-tag
```

Then repeat section 1 with a corrected commit.
````

- [ ] **Step 2: Verify ASCII only**

```powershell
Select-String -Path E:\repos\AALS\docs\release\desktop-release.md -Pattern '[^\x00-\x7F]'
```

Expected: no output.

- [ ] **Step 3: Commit**

```powershell
git add docs/release/desktop-release.md
git commit -m "docs(release): add desktop release runbook" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Dry-run tag test on a throwaway branch

**Files:** none committed to the feature branch. The throwaway branch is deleted at the end.

- [ ] **Step 1: Create the throwaway branch and a prerelease version**

```powershell
git switch -c ci/release-dryrun-s6
npm --prefix app run release:bump -- 0.1.1-rc.1 --allow-dirty
git log --oneline -1
git tag --list v0.1.1-rc.1
```

Expected: the bump commit is at the top of `git log`, and `git tag --list v0.1.1-rc.1` prints
`v0.1.1-rc.1`. The `--allow-dirty` flag is needed only because `.claude/settings.json` is
pre-modified; the script commits only the two package files.

- [ ] **Step 2: Push the branch and the tag**

```powershell
git push -u origin ci/release-dryrun-s6
git push origin v0.1.1-rc.1
```

Expected: both pushes succeed. The tag push starts a `release-desktop` run.

- [ ] **Step 3: Watch the run**

```powershell
gh run list --workflow release-desktop --limit 3
gh run watch --exit-status
```

Expected: `build (win)` and `build (mac)` succeed with `UNSIGNED` warnings (REQUIRE_SIGNING unset,
signing secrets absent), `release` succeeds. A failure at `Build installers` with a `ConfigError`
naming `AUTH0_*` means the Auth0 secrets are missing (Task 0 step 5); that is an owner action, not a
workflow bug. Record the exact failure message in the report.

- [ ] **Step 4: Verify the draft release**

```powershell
gh release view v0.1.1-rc.1 --json isDraft,tagName,assets
```

Expected: `"isDraft": true`, `"tagName": "v0.1.1-rc.1"`, and assets include an `.exe`, a `.dmg`,
a `-mac.zip`, `latest.yml`, `latest-mac.yml`, and `SHA256SUMS.txt`.

- [ ] **Step 5: Clean up the dry run**

```powershell
gh release delete v0.1.1-rc.1 --yes --cleanup-tag
git push origin --delete ci/release-dryrun-s6
git switch feat/s6-release-workflow
git branch -D ci/release-dryrun-s6
git tag --delete v0.1.1-rc.1
```

Expected: release deleted, remote tag removed by `--cleanup-tag`, remote branch deleted, back on
`feat/s6-release-workflow`, local throwaway branch and local tag removed. Confirm:

```powershell
git ls-remote --tags origin v0.1.1-rc.1
git branch --show-current
```

Expected: first prints nothing; second prints `feat/s6-release-workflow`.

Note: the bump commit exists only on the deleted throwaway branch, so the feature branch keeps its
version at `0.1.0`.

---

## Task 7: Final verification and commit state

**Files:** none modified.

- [ ] **Step 1: Run the release gate locally**

```powershell
npx jest app/scripts
```

Expected: all `app/scripts` suites pass with `0 failed`. Paste the `Tests:` summary line into the
report.

- [ ] **Step 2: Confirm the scope of changes**

```powershell
git diff --stat HEAD~5 HEAD -- .github app docs/release
```

Expected: changes only in `.github/workflows/release-desktop.yml`, `app/scripts/bump-version.js`,
`app/scripts/bump-version.test.js`, `app/scripts/upload-release.js`,
`app/scripts/upload-release.test.js`, `app/package.json`, `app/electron-builder.json`,
`app/.gitignore`, `docs/release/desktop-release.md`. Nothing under `.github/workflows/ci.yml`,
`app/scripts/build-dist.js`, `app/scripts/verify-signature.js`, or `app/scripts/write-config.js`.

- [ ] **Step 3: ASCII check on every touched file**

```powershell
git diff --name-only HEAD~5 HEAD | ForEach-Object { Select-String -Path $_ -Pattern '[^\x00-\x7F]' }
```

Expected: no output.

- [ ] **Step 4: Report**

Report to the coordinator: branch name, commit list (`git log --oneline -6`), Jest summary, actionlint
exit code, dry-run result (pass, or the exact owner-action failure), and the open owner actions from
the Seam Contracts section. Do not publish or promote any release.

---

## Acceptance Checklist

- [ ] `release-desktop.yml` passes actionlint with exit 0.
- [ ] Tag builds run Jest on `app/scripts`, verify signatures only when signed, upload artifacts, and
      create a draft release with `SHA256SUMS.txt`.
- [ ] Missing signing secrets produce an UNSIGNED warning and a passing dry run (unless
      `REQUIRE_SIGNING` is set).
- [ ] Missing Auth0 secrets fail the build with the `ConfigError` from write-config (fail-closed).
- [ ] `npm --prefix app run release:bump -- <version>` refuses main, dirty trees, and existing tags.
- [ ] `upload-release.js` never prints the token and refuses non-https feed URLs except localhost.
- [ ] `publish.owner` is `jchildree`; no `YOUR_GITHUB_ORG` remains in `app/electron-builder.json`.
- [ ] Dry-run tag test left no release, tag, or branch behind.
- [ ] No non-ASCII characters in any touched file.
