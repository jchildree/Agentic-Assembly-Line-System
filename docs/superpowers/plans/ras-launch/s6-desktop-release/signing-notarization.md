# Code Signing and Notarization Setup - Implementation Plan

Plan ID: s6-desktop-release/signing-notarization
Parent: ADR-0002 (docs/superpowers/adrs/0002-launch-readiness-scope.md), section 6 (Desktop app release)
Size: leaf, ~100k execution tokens
Repo: E:\repos\AALS (branch: create `feat/s6-signing-notarization` from the current feature branch if you are on main)

---

## Goal

Make the Electron desktop app (`app/`) buildable as a signed and notarized macOS DMG/ZIP and a
signed Windows NSIS installer, with an unsigned developer fallback so builds keep working before
certificates exist. Add a verification script used locally and in CI, a release workflow that
consumes the secret names below, and a runbook for the owner-only acquisition steps.

Out of scope: the updater feed and download page (owned by the s6 updater plan), Electron
hardening (CSP, navigation blocking), and the hosted-service Docker image.

## Owner Actions (NON-AUTOMATABLE)

These steps require a human with the Apple and Microsoft accounts and a payment method. No agent
can perform them. Each is documented step by step in `docs/release/signing.md` (Task 1). Execution
of this plan does NOT block on them: the unsigned fallback (Task 5) lets every later task proceed.

- [OWNER] Enroll in the Apple Developer Program (USD 99/yr). Organization enrollment needs a D-U-N-S
  number and can take days to weeks; individual enrollment is usually within days.
- [OWNER] Create a Developer ID Application certificate, export it as .p12 with a password.
- [OWNER] Create an App Store Connect Team API key (role Developer). Download the .p8 once. Record
  the Key ID and Issuer ID. Record the Team ID.
- [OWNER] Choose the Windows signing path. This plan automates Azure Trusted Signing. An OV/EV
  certificate from a cloud HSM vendor needs a vendor client and is a follow-up (see runbook).
- [OWNER] Create the Azure Trusted Signing account, certificate profile, and service principal, then
  assign the signer role. Identity validation can take days to weeks.
- [OWNER] Add GitHub repository secrets and variables listed in the Seam Contracts section.

## Architecture Summary

```
app/electron-builder.json        static base config (committed)
app/scripts/build-dist.js        reads base config, applies signing mode from env, calls electron-builder API
                                 - signed:   adds win.azureSignOptions from env; mac keeps hardened runtime + notarize
                                 - unsigned: strips signing, mac identity null, win sign null
app/scripts/generate-icons.js    builds app/build/icon.ico and icon.icns from app/assets/ourobores-icon.png
app/scripts/verify-signature.js  codesign/spctl/stapler (mac), signtool verify (win); exit 0 or 1
.github/workflows/release-desktop.yml  matrix win/mac, tag-triggered, REQUIRE_SIGNING=1 on tags
```

Signing mode resolution (pure function `resolveSigning` in build-dist.js):

- `--unsigned` flag forces unsigned.
- mac signed when CSC_LINK, CSC_KEY_PASSWORD and a notary credential set are all present.
  Notary credential set A: APPLE_API_KEY (path to .p8), APPLE_API_KEY_ID, APPLE_API_ISSUER.
  Set B: APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID.
- win signed when AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_TS_ENDPOINT,
  AZURE_TS_ACCOUNT, AZURE_TS_PROFILE, AZURE_PUBLISHER_NAME are all present.
- If a platform is not signed and REQUIRE_SIGNING=1, the build throws and lists missing variables.
  Otherwise it builds unsigned and prints a warning.

## Seam Contracts

### Inputs this plan needs (from other work or the environment)

- I1: Node 20 and npm available. `app/package.json` exists with electron ^31, electron-builder ^26.
- I2: `app/assets/ourobores-icon.png` exists (1000719 bytes, present in repo).
- I3: Root `jest` config has no `roots` restriction, so tests under `app/scripts/` are discovered by
  `npx jest` from the repo root (verified: root package.json jest block only sets transform).
- I4: No other plan edits `app/electron-builder.json`, `app/build/`, or `app/scripts/`. If the s6
  updater plan edits the `publish` block, it must keep the `mac.target` zip entry added here.

### Outputs this plan provides

- O1: `app/build/icon.ico`, `app/build/icon.icns` (consumed by electron-builder and by the updater and
  download-page plans for branding).
- O2: `app/build/entitlements.mac.plist`, `app/build/entitlements.mac.inherit.plist`.
- O3: npm scripts in `app/package.json`:
  - `icons` -> `node scripts/generate-icons.js`
  - `dist:win` -> `node scripts/build-dist.js --platform win`
  - `dist:mac` -> `node scripts/build-dist.js --platform mac`
  - `dist:unsigned` -> `node scripts/build-dist.js --platform win --unsigned && node scripts/build-dist.js --platform mac --unsigned`
  - `verify:signature` -> `node scripts/verify-signature.js`
- O4: Artifacts in `app/dist/` with electron-builder default names:
  `Agentic Assembly Line Setup 0.1.0.exe`, `Agentic Assembly Line-0.1.0.dmg`,
  `Agentic Assembly Line-0.1.0-mac.zip`, plus `latest.yml`, `latest-mac.yml`, and `.blockmap` files.
  The updater plan consumes the `latest*.yml` metadata and the mac zip. Do not rename these.
- O5: Signing status is observable as: build exit code, `verify-signature.js` exit code, and the
  presence of `identity` in build logs. No status file is written.
- O6: GitHub Actions workflow `release-desktop` with artifacts uploaded as workflow artifacts (not
  published to a release). Publishing is owned by the updater plan.
- O7: Runbook `docs/release/signing.md`.

### Secret and variable names (CONSUMED by `release-desktop.yml`; the owner must create them)

Secrets (repository secrets):

| Name | Used by | Meaning |
|------|---------|---------|
| CSC_LINK | mac job | base64 of the Developer ID Application .p12 |
| CSC_KEY_PASSWORD | mac job | password for the .p12 |
| APPLE_API_KEY_P8 | mac job | base64 of the App Store Connect .p8 (CI writes it to a file and sets APPLE_API_KEY to the path) |
| APPLE_API_KEY_ID | mac job | Key ID (additional name, required by electron-builder notarize set A) |
| APPLE_API_ISSUER | mac job | Issuer ID (owner-listed name) |
| APPLE_TEAM_ID | mac job | Team ID (owner-listed name) |
| APPLE_ID | mac job | optional, notary set B only |
| APPLE_APP_SPECIFIC_PASSWORD | mac job | optional, notary set B only |
| AZURE_TENANT_ID | win job | owner-listed name |
| AZURE_CLIENT_ID | win job | owner-listed name |
| AZURE_CLIENT_SECRET | win job | owner-listed name |

Variables (repository variables, non-secret; deviation from the owner list: these are configuration, not
credentials, so they are not secrets): AZURE_TS_ENDPOINT (e.g. https://eus.codesigning.azure.net for
East US; the owner picks the region at account creation), AZURE_TS_ACCOUNT, AZURE_TS_PROFILE,
AZURE_PUBLISHER_NAME (must match the certificate subject organization).

Deviation note: the owner list named `APPLE_ID or APPLE_API_KEY`. This plan uses the API key path
(`APPLE_API_KEY_P8` secret, plus `APPLE_API_KEY_ID`) as primary, and Apple ID as the alternative set B.

---

## File Map (exact)

Create:
- docs/release/signing.md
- app/build/icon.ico
- app/build/icon.icns
- app/build/entitlements.mac.plist
- app/build/entitlements.mac.inherit.plist
- app/scripts/generate-icons.js
- app/scripts/generate-icons.test.js
- app/scripts/build-dist.js
- app/scripts/build-dist.test.js
- app/scripts/verify-signature.js
- app/scripts/verify-signature.test.js
- .github/workflows/release-desktop.yml

Modify:
- app/electron-builder.json
- app/package.json (scripts and devDependencies)
- app/package-lock.json (regenerated by npm install)
- .gitignore (only if `app/dist` is not already ignored; Task 2 step 1 checks)

---

## Task 1: Runbook (docs/release/signing.md)

**Files:** Create `docs/release/signing.md`

- [ ] **Step 1: Write the runbook**

Create `E:/repos/AALS/docs/release/signing.md` with exactly this content (ASCII only):

```markdown
# Desktop App Code Signing and Notarization Runbook

Scope: Electron app in app/ (productName "Agentic Assembly Line", appId com.aal.desktop).
Owner-only steps are marked [OWNER]. No automation can perform them.
Costs and lead times are approximate at time of writing; verify current pricing at purchase.

## 0. Decision summary

| Platform | Path | Cost (approx.) | Lead time (approx.) | Automated in CI |
|----------|------|----------------|---------------------|-----------------|
| macOS | Developer ID Application cert + notarytool (API key) | USD 99/yr Apple Developer Program | individual: days; organization (needs D-U-N-S): days to weeks | yes (mac job) |
| Windows | Azure Trusted Signing (recommended) | roughly USD 10/month basic tier | identity validation: days to weeks | yes (win job) |
| Windows | OV or EV cert from a cloud HSM vendor (DigiCert KeyLocker, SSL.com eSigner, etc.) | roughly USD 300-700/yr | 1-2 weeks incl. org validation | no, follow-up task |

Why no .pfx for Windows: since 2023 the CA/Browser Forum requires code-signing keys to live in an
HSM. New OV/EV certificates cannot be exported as files. Azure Trusted Signing and cloud HSM vendors
sign remotely.

## 1. Apple (macOS)

1. [OWNER] Enroll at developer.apple.com (Apple Developer Program). For an organization, obtain a
   D-U-N-S number first.
2. [OWNER] Create a Developer ID Application certificate: Xcode > Settings > Accounts > Manage
   Certificates > + > Developer ID Application, or use the developer portal with a CSR.
3. [OWNER] Export the certificate and private key from Keychain Access as a .p12 with a strong
   password. Keep the password for CSC_KEY_PASSWORD.
4. [OWNER] Create an App Store Connect Team API key: App Store Connect > Users and Access >
   Integrations > Team Keys > Generate, role Developer. Download the AuthKey_<KEYID>.p8 file once.
   Record the Key ID and the Issuer ID shown on that page.
5. [OWNER] Record the Team ID from developer.apple.com > Membership details.
6. Encode the secrets (run on the owner machine, never commit the output):
   - macOS: `base64 -i DeveloperIDApplication.p12 | pbcopy`
   - Git Bash on Windows: `base64 -w0 DeveloperIDApplication.p12`
   - `base64 -w0 AuthKey_XXXX.p8` for APPLE_API_KEY_P8 (the CI job decodes it to a file).
7. [OWNER] Add repository secrets: CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY_P8, APPLE_API_KEY_ID,
   APPLE_API_ISSUER, APPLE_TEAM_ID.

Notes: electron-builder notarizes via @electron/notarize. An app-specific password (APPLE_ID set)
still works but the API key is preferred because it is not tied to a personal Apple ID.

## 2. Windows (Azure Trusted Signing, recommended)

1. [OWNER] Create an Azure subscription and a Trusted Signing account (region chosen here; the
   endpoint is https://<region>.codesigning.azure.net, e.g. eus for East US).
2. [OWNER] Complete identity validation for the publisher. Expect days to weeks.
3. [OWNER] Create a certificate profile of type Public Trust. Record the profile name, the account
   name, and the publisher name (must match the validated organization/individual name).
4. [OWNER] Create an Entra ID app registration (service principal) and a client secret. Record
   tenant ID, client ID, client secret.
5. [OWNER] Assign the role "Trusted Signing Certificate Profile Signer" on the certificate profile
   to the service principal.
6. [OWNER] Add repository secrets AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET.
7. [OWNER] Add repository variables AZURE_TS_ENDPOINT, AZURE_TS_ACCOUNT, AZURE_TS_PROFILE,
   AZURE_PUBLISHER_NAME.

## 3. Windows (OV/EV via cloud HSM, follow-up)

Not automated by this plan. If chosen: buy the certificate, complete organization validation,
install the vendor client on the signing machine, and sign by one of two routes:
- signtool with the vendor's CSP/KSP (for example DigiCert KeyLocker), or
- a custom electron-builder `win.sign` hook calling the vendor CLI.
Open a follow-up plan to add the hook and a CI runner that can reach the vendor.

## 4. Local builds

- Unsigned developer build (no certs needed): `cd app && npm run dist:unsigned`
- Signed mac build locally: set CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY, APPLE_API_KEY_ID,
  APPLE_API_ISSUER, APPLE_TEAM_ID, then `cd app && npm run dist:mac`
- Verify: `cd app && npm run verify:signature -- --target "dist/mac-universal/Agentic Assembly Line.app"`
  (adjust the path to the built .app or the .exe)

## 5. Release checklist

- [ ] Tag vX.Y.Z on main. Workflow `release-desktop` runs with REQUIRE_SIGNING=1.
- [ ] Both matrix jobs pass signature verification (no --allow-unsigned).
- [ ] Download the artifacts; on macOS run `spctl --assess --type execute -vv` on the app.
- [ ] On Windows, right-click the .exe > Properties > Digital Signatures shows the publisher.
- [ ] Updater plan has consumed latest.yml and latest-mac.yml.
```

- [ ] **Step 2: Verify ASCII**

Run: `cd E:/repos/AALS && grep -nP '[^\x00-\x7F]' docs/release/signing.md; echo "exit=$?"`
Expected: no matching lines and `exit=1`.

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add docs/release/signing.md && git commit -m "docs(release): add code signing and notarization runbook

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Dev dependencies, icon generator, and icon assets

**Files:**
- Modify: `app/package.json`, `app/package-lock.json`, possibly `.gitignore`
- Create: `app/scripts/generate-icons.js`, `app/scripts/generate-icons.test.js`
- Create: `app/build/icon.ico`, `app/build/icon.icns`

- [ ] **Step 1: Check dist ignore**

Run: `cd E:/repos/AALS && git check-ignore -v app/dist; echo "exit=$?"`
Expected: a matching rule line and `exit=0` if already ignored. If `exit=1`, append `app/dist/` to `.gitignore`
(one line, with a trailing newline) and include `.gitignore` in the Task 2 commit.

- [ ] **Step 2: Install dependencies**

Run: `cd E:/repos/AALS/app && npm install --save-dev sharp@^0.33.5 png-to-ico@^2.1.8`
Expected: exit 0, `package.json` devDependencies now list `"sharp"` and `"png-to-ico"`.

Verify the CJS export shape of png-to-ico:
Run: `cd E:/repos/AALS/app && node -e "console.log(typeof require('png-to-ico'), typeof require('sharp'))"`
Expected output: `function function`

If png-to-ico prints `object`, change the require in Step 4 to `require('png-to-ico').default`.

- [ ] **Step 3: Write the failing test**

Create `E:/repos/AALS/app/scripts/generate-icons.test.js`:

```js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateIcons, buildIcns, ICO_SIZES, ICNS_CHUNKS } = require('./generate-icons');

const SOURCE = path.join(__dirname, '..', 'assets', 'ourobores-icon.png');

describe('buildIcns', () => {
  test('wraps chunks with big-endian length headers', () => {
    const payload = Buffer.from([1, 2, 3, 4]);
    const out = buildIcns([['ic08', payload]]);
    expect(out.toString('ascii', 0, 4)).toBe('icns');
    expect(out.readUInt32BE(4)).toBe(out.length);
    expect(out.toString('ascii', 8, 12)).toBe('ic08');
    expect(out.readUInt32BE(12)).toBe(payload.length + 8);
    expect(out.subarray(16)).toEqual(payload);
  });
});

describe('generateIcons', () => {
  test('writes a multi-size ICO and an ICNS with valid headers', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
    const result = await generateIcons({ source: SOURCE, outDir });
    const ico = fs.readFileSync(result.ico);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(ICO_SIZES.length);
    const icns = fs.readFileSync(result.icns);
    expect(icns.toString('ascii', 0, 4)).toBe('icns');
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    expect(ICNS_CHUNKS.map(([t]) => t)).toEqual(['ic08', 'ic09', 'ic10']);
  }, 120000);
});
```

- [ ] **Step 4: Run the test to see it fail**

Run: `cd E:/repos/AALS && npx jest app/scripts/generate-icons.test.js`
Expected: FAIL with "Cannot find module './generate-icons'".

- [ ] **Step 5: Implement the generator**

Create `E:/repos/AALS/app/scripts/generate-icons.js`:

```js
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico');

const ICO_SIZES = [16, 32, 48, 256];
const ICNS_CHUNKS = [['ic08', 256], ['ic09', 512], ['ic10', 1024]];

async function renderPng(source, size) {
  return sharp(source)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

function buildIcns(chunks) {
  const parts = [];
  for (const [type, data] of chunks) {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(data.length + 8, 4);
    parts.push(header, data);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 4, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

async function generateIcons({ source, outDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const icoPngs = [];
  for (const size of ICO_SIZES) icoPngs.push(await renderPng(source, size));
  const ico = await pngToIco(icoPngs);
  const icoPath = path.join(outDir, 'icon.ico');
  fs.writeFileSync(icoPath, ico);

  const icnsChunks = [];
  for (const [type, size] of ICNS_CHUNKS) icnsChunks.push([type, await renderPng(source, size)]);
  const icnsPath = path.join(outDir, 'icon.icns');
  fs.writeFileSync(icnsPath, buildIcns(icnsChunks));
  return { ico: icoPath, icns: icnsPath };
}

module.exports = { generateIcons, buildIcns, ICO_SIZES, ICNS_CHUNKS };

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  generateIcons({
    source: path.join(root, 'assets', 'ourobores-icon.png'),
    outDir: path.join(root, 'build'),
  })
    .then((r) => console.log('wrote', r.ico, r.icns))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
```

Add the npm script: in `app/package.json` `"scripts"` add `"icons": "node scripts/generate-icons.js"`.

- [ ] **Step 6: Run tests to pass**

Run: `cd E:/repos/AALS && npx jest app/scripts/generate-icons.test.js`
Expected: PASS, 2 tests.

- [ ] **Step 7: Generate the real icon assets**

Run: `cd E:/repos/AALS/app && npm run icons`
Expected output: `wrote ...\app\build\icon.ico ...\app\build\icon.icns`
Then run: `cd E:/repos/AALS && ls -l app/build/icon.ico app/build/icon.icns`
Expected: both files exist and are each more than 10 KB.

- [ ] **Step 8: Commit**

```bash
cd E:/repos/AALS && git add app/package.json app/package-lock.json app/scripts/generate-icons.js app/scripts/generate-icons.test.js app/build/icon.ico app/build/icon.icns && git commit -m "feat(app): generate ICO and ICNS icons from ourobores source png

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```
(Add `.gitignore` to the `git add` if Step 1 modified it.)

---

## Task 3: Entitlements plists

**Files:**
- Create: `app/build/entitlements.mac.plist`, `app/build/entitlements.mac.inherit.plist`

Electron needs JIT and unsigned executable memory under the hardened runtime (V8). Helper processes
inherit the same entitlements. Keychain access (keytar) uses the user's default keychain and needs no
extra entitlement. Network client is needed for the hosted API and Auth0.

- [ ] **Step 1: Create the main entitlements**

Create `E:/repos/AALS/app/build/entitlements.mac.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.network.client</key>
  <true/>
</dict>
</plist>
```

- [ ] **Step 2: Create the inherit entitlements**

Create `E:/repos/AALS/app/build/entitlements.mac.inherit.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.inherit</key>
  <true/>
</dict>
</plist>
```

- [ ] **Step 3: Validate XML**

Run: `cd E:/repos/AALS/app/build && node -e "const fs=require('fs');for(const f of ['entitlements.mac.plist','entitlements.mac.inherit.plist']){const s=fs.readFileSync(f,'utf8');if(!s.includes('<plist version=\"1.0\">')||!s.includes('</plist>'))throw new Error(f);console.log('ok',f)}"`
Expected: `ok entitlements.mac.plist` and `ok entitlements.mac.inherit.plist`.
On macOS owners can also run `plutil -lint` on each file (expected `OK`).

- [ ] **Step 4: Commit**

```bash
cd E:/repos/AALS && git add app/build/entitlements.mac.plist app/build/entitlements.mac.inherit.plist && git commit -m "build(app): add hardened runtime entitlements for macOS

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: electron-builder.json

**Files:**
- Modify: `app/electron-builder.json` (full replacement, shown below)

Changes: mac hardened runtime, gatekeeperAssess false, entitlements, notarize; win signtoolOptions
(Azure values injected at build time by build-dist.js, because they are owner-specific and must not be
committed as placeholders); nsis options; mac zip target (required by electron-updater for macOS
auto-update, consumed by the updater plan). The `publish` block is left unchanged and is owned by the
updater plan.

- [ ] **Step 1: Replace the file**

Overwrite `E:/repos/AALS/app/electron-builder.json` with exactly this content (read it first with the
Read tool, then use Write, because Write requires a prior read):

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
    "icon": "build/icon.ico",
    "signtoolOptions": {
      "signingHashAlgorithms": ["sha256"],
      "rfc3161TimeStampServer": "http://timestamp.digicert.com"
    }
  },
  "mac": {
    "target": [
      { "target": "dmg", "arch": ["x64", "arm64"] },
      { "target": "zip", "arch": ["x64", "arm64"] }
    ],
    "icon": "build/icon.icns",
    "category": "public.app-category.developer-tools",
    "hardenedRuntime": true,
    "gatekeeperAssess": false,
    "entitlements": "build/entitlements.mac.plist",
    "entitlementsInherit": "build/entitlements.mac.inherit.plist",
    "notarize": true
  },
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "shortcutName": "Agentic Assembly Line",
    "deleteAppDataOnUninstall": false,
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

- [ ] **Step 2: Validate JSON (UTF-8, no BOM)**

Run: `cd E:/repos/AALS/app && node -e "const c=require('./electron-builder.json');console.log(c.mac.hardenedRuntime,c.mac.gatekeeperAssess,c.mac.notarize,c.win.signtoolOptions.signingHashAlgorithms[0])"`
Expected output: `true false true sha256`

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add app/electron-builder.json && git commit -m "build(app): harden mac config, add signtool, nsis, and zip targets

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: build-dist.js with signing mode and unsigned fallback

**Files:**
- Create: `app/scripts/build-dist.js`, `app/scripts/build-dist.test.js`
- Modify: `app/package.json` scripts

Pure functions are exported for tests: `resolveSigning(env, platform, opts)` and
`applySigningMode(config, signing)`. electron-builder is required lazily inside `runBuild`, so tests do
not load it.

- [ ] **Step 1: Write the failing tests**

Create `E:/repos/AALS/app/scripts/build-dist.test.js`:

```js
'use strict';
const { resolveSigning, applySigningMode } = require('./build-dist');

const MAC_SIGN_ENV = {
  CSC_LINK: 'BASE64',
  CSC_KEY_PASSWORD: 'pw',
  APPLE_API_KEY: '/tmp/k.p8',
  APPLE_API_KEY_ID: 'KEYID',
  APPLE_API_ISSUER: 'ISS',
  APPLE_TEAM_ID: 'TEAM',
};
const WIN_SIGN_ENV = {
  AZURE_TENANT_ID: 't',
  AZURE_CLIENT_ID: 'c',
  AZURE_CLIENT_SECRET: 's',
  AZURE_TS_ENDPOINT: 'https://eus.codesigning.azure.net',
  AZURE_TS_ACCOUNT: 'acct',
  AZURE_TS_PROFILE: 'prof',
  AZURE_PUBLISHER_NAME: 'Pub',
};
const BASE = {
  win: { target: [], icon: 'build/icon.ico', signtoolOptions: { signingHashAlgorithms: ['sha256'] } },
  mac: { target: [], hardenedRuntime: true, gatekeeperAssess: false, entitlements: 'e.plist', entitlementsInherit: 'i.plist', notarize: true },
};

describe('resolveSigning', () => {
  test('mac signed with API key notary set', () => {
    expect(resolveSigning(MAC_SIGN_ENV, 'mac', {}).signed).toBe(true);
  });
  test('mac signed with Apple ID notary set', () => {
    const env = { CSC_LINK: 'x', CSC_KEY_PASSWORD: 'y', APPLE_ID: 'a', APPLE_APP_SPECIFIC_PASSWORD: 'p', APPLE_TEAM_ID: 'T' };
    expect(resolveSigning(env, 'mac', {}).signed).toBe(true);
  });
  test('mac unsigned when notary creds missing', () => {
    const env = { CSC_LINK: 'x', CSC_KEY_PASSWORD: 'y' };
    const r = resolveSigning(env, 'mac', {});
    expect(r.signed).toBe(false);
    expect(r.missing).toContain('notary credentials');
  });
  test('win signed with Azure variables', () => {
    expect(resolveSigning(WIN_SIGN_ENV, 'win', {}).signed).toBe(true);
  });
  test('forced unsigned flag wins over complete env', () => {
    expect(resolveSigning(WIN_SIGN_ENV, 'win', { unsigned: true }).signed).toBe(false);
  });
  test('REQUIRE_SIGNING=1 throws when signing is incomplete', () => {
    expect(() => resolveSigning({ REQUIRE_SIGNING: '1' }, 'win', {})).toThrow(/AZURE_TENANT_ID/);
  });
});

describe('applySigningMode', () => {
  test('unsigned strips signing and notarization on mac', () => {
    const out = applySigningMode(BASE, { platform: 'mac', signed: false });
    expect(out.mac.identity).toBeNull();
    expect(out.mac.notarize).toBe(false);
    expect(out.mac.hardenedRuntime).toBe(false);
    expect(out.mac.entitlements).toBeUndefined();
  });
  test('signed mac keeps hardened runtime and notarize', () => {
    const out = applySigningMode(BASE, { platform: 'mac', signed: true });
    expect(out.mac.hardenedRuntime).toBe(true);
    expect(out.mac.notarize).toBe(true);
    expect(out.mac.entitlements).toBe('e.plist');
  });
  test('signed win injects azureSignOptions and keeps signtoolOptions', () => {
    const out = applySigningMode(BASE, { platform: 'win', signed: true, azure: { endpoint: 'e', codeSigningAccountName: 'a', certificateProfileName: 'p', publisherName: 'P' } });
    expect(out.win.azureSignOptions.certificateProfileName).toBe('p');
    expect(out.win.signtoolOptions.signingHashAlgorithms).toEqual(['sha256']);
  });
  test('unsigned win removes signing options and sets sign null', () => {
    const out = applySigningMode(BASE, { platform: 'win', signed: false });
    expect(out.win.signtoolOptions).toBeUndefined();
    expect(out.win.azureSignOptions).toBeUndefined();
    expect(out.win.sign).toBeNull();
  });
  test('does not mutate the input config', () => {
    const copy = JSON.stringify(BASE);
    applySigningMode(BASE, { platform: 'mac', signed: false });
    applySigningMode(BASE, { platform: 'win', signed: true, azure: { endpoint: 'e', codeSigningAccountName: 'a', certificateProfileName: 'p', publisherName: 'P' } });
    expect(JSON.stringify(BASE)).toBe(copy);
  });
});
```

Note: the test file contains `/tmp/k.p8` as a fake string value only; it is never read.

- [ ] **Step 2: Run to see it fail**

Run: `cd E:/repos/AALS && npx jest app/scripts/build-dist.test.js`
Expected: FAIL with "Cannot find module './build-dist'".

- [ ] **Step 3: Implement build-dist.js**

Create `E:/repos/AALS/app/scripts/build-dist.js`:

```js
'use strict';
const fs = require('fs');
const path = require('path');

const MAC_NOTARY_A = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER'];
const MAC_NOTARY_B = ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'];
const WIN_AZURE = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_TS_ENDPOINT', 'AZURE_TS_ACCOUNT', 'AZURE_TS_PROFILE', 'AZURE_PUBLISHER_NAME'];

function hasAll(env, names) {
  return names.every((n) => Boolean(env[n]));
}

function resolveSigning(env, platform, opts = {}) {
  if (opts.unsigned) return { signed: false, missing: ['--unsigned flag'] };
  let missing = [];
  if (platform === 'mac') {
    if (!env.CSC_LINK) missing.push('CSC_LINK');
    if (!env.CSC_KEY_PASSWORD) missing.push('CSC_KEY_PASSWORD');
    if (!hasAll(env, MAC_NOTARY_A) && !hasAll(env, MAC_NOTARY_B)) missing.push('notary credentials');
  } else if (platform === 'win') {
    missing = WIN_AZURE.filter((n) => !env[n]);
  } else {
    throw new Error(`unknown platform: ${platform}`);
  }
  const signed = missing.length === 0;
  if (!signed && env.REQUIRE_SIGNING === '1') {
    throw new Error(`signing required for ${platform} but missing: ${missing.join(', ')}`);
  }
  return { signed, missing };
}

function applySigningMode(config, signing) {
  const cfg = JSON.parse(JSON.stringify(config));
  if (signing.platform === 'mac') {
    if (!signing.signed) {
      cfg.mac.identity = null;
      cfg.mac.notarize = false;
      cfg.mac.hardenedRuntime = false;
      delete cfg.mac.entitlements;
      delete cfg.mac.entitlementsInherit;
    }
  } else if (signing.platform === 'win') {
    if (signing.signed) {
      cfg.win.azureSignOptions = signing.azure;
    } else {
      delete cfg.win.signtoolOptions;
      delete cfg.win.azureSignOptions;
      cfg.win.sign = null;
    }
  }
  return cfg;
}

function azureOptionsFromEnv(env) {
  return {
    publisherName: env.AZURE_PUBLISHER_NAME,
    endpoint: env.AZURE_TS_ENDPOINT,
    codeSigningAccountName: env.AZURE_TS_ACCOUNT,
    certificateProfileName: env.AZURE_TS_PROFILE,
  };
}

function parseArgs(argv) {
  const out = { platform: null, unsigned: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--platform') out.platform = argv[++i];
    else if (argv[i] === '--unsigned') out.unsigned = true;
  }
  if (out.platform !== 'win' && out.platform !== 'mac') {
    throw new Error('usage: build-dist.js --platform win|mac [--unsigned]');
  }
  return out;
}

async function runBuild({ platform, unsigned, env, root }) {
  const { build, Platform } = require('electron-builder');
  const base = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8'));
  const resolved = resolveSigning(env, platform, { unsigned });
  if (!resolved.signed) {
    console.warn(`[build-dist] ${platform} build is UNSIGNED. Missing: ${resolved.missing.join(', ')}`);
  }
  if (platform === 'mac' && !resolved.signed) env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  const config = applySigningMode(base, {
    platform,
    signed: resolved.signed,
    azure: platform === 'win' ? azureOptionsFromEnv(env) : undefined,
  });
  const targets = platform === 'win' ? Platform.WINDOWS.createTarget() : Platform.MAC.createTarget();
  await build({ projectDir: root, targets, config, publish: 'never' });
}

module.exports = { resolveSigning, applySigningMode, azureOptionsFromEnv, parseArgs };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  runBuild({ platform: args.platform, unsigned: args.unsigned, env: process.env, root: path.resolve(__dirname, '..') })
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
}
```

Note on `env` mutation: `runBuild` sets `process.env` key for mac unsigned. That is intentional.

Note on `applySigningMode` for win signed: `signing.azure` is passed from `azureOptionsFromEnv`; when `signing.azure` is undefined for win signed, electron-builder gets undefined. Callers always pass it on win.

- [ ] **Step 4: Run tests to pass**

Run: `cd E:/repos/AALS && npx jest app/scripts/build-dist.test.js`
Expected: PASS, 11 tests.

- [ ] **Step 5: Add npm scripts**

In `app/package.json` `"scripts"`, replace the existing `dist:win` and `dist:mac` values and add the new scripts:

```json
"dist:win": "node scripts/build-dist.js --platform win",
"dist:mac": "node scripts/build-dist.js --platform mac",
"dist:unsigned": "node scripts/build-dist.js --platform win --unsigned && node scripts/build-dist.js --platform mac --unsigned",
"verify:signature": "node scripts/verify-signature.js",
"icons": "node scripts/generate-icons.js"
```

Keep the existing `build`, `start`, `dev`, `preview`, `postinstall`, and `build:electron` entries.

- [ ] **Step 6: Smoke-test the unsigned fallback on this machine**

Run: `cd E:/repos/AALS/app && npm run dist:unsigned`
Expected: two `UNSIGNED` warnings, then electron-builder output. On Windows the run builds the NSIS
exe. The mac step may fail on Windows because electron-builder cannot build dmg/zip on Windows
without macOS tooling; in that case the expected output is the mac step's error, and the Windows
artifact `app/dist/Agentic Assembly Line Setup 0.1.0.exe` must exist. Record which outcome you saw.
Verify: `cd E:/repos/AALS && ls "app/dist/Agentic Assembly Line Setup 0.1.0.exe"`

- [ ] **Step 7: Commit**

```bash
cd E:/repos/AALS && git add app/scripts/build-dist.js app/scripts/build-dist.test.js app/package.json && git commit -m "feat(app): signing-mode aware build script with unsigned fallback

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: verify-signature.js

**Files:**
- Create: `app/scripts/verify-signature.js`, `app/scripts/verify-signature.test.js`

`buildVerifyCommands` is pure and tested. `findSigntool` prefers `SIGNTOOL_PATH`, then the newest Windows
SDK x64 signtool, then `signtool` on PATH.

- [ ] **Step 1: Write the failing tests**

Create `E:/repos/AALS/app/scripts/verify-signature.test.js`:

```js
'use strict';
const { buildVerifyCommands, findSigntool } = require('./verify-signature');

describe('buildVerifyCommands', () => {
  test('mac app runs codesign deep strict, spctl execute, and stapler', () => {
    const cmds = buildVerifyCommands({ platform: 'darwin', target: '/x/App.app' });
    expect(cmds.map((c) => c.cmd)).toEqual(['codesign', 'spctl', 'xcrun']);
    expect(cmds[0].args).toEqual(['--verify', '--deep', '--strict', '--verbose=2', '/x/App.app']);
    expect(cmds[1].args).toContain('execute');
    expect(cmds[2].args).toEqual(['stapler', 'validate', '/x/App.app']);
  });
  test('mac dmg uses spctl open context', () => {
    const cmds = buildVerifyCommands({ platform: 'darwin', target: '/x/App.dmg' });
    expect(cmds[1].args).toEqual(['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', '/x/App.dmg']);
  });
  test('windows runs signtool verify with the given path', () => {
    const cmds = buildVerifyCommands({ platform: 'win32', target: 'C:\\x\\Setup.exe', signtoolPath: 'C:\\sdk\\signtool.exe' });
    expect(cmds).toEqual([{ cmd: 'C:\\sdk\\signtool.exe', args: ['verify', '/pa', '/v', 'C:\\x\\Setup.exe'] }]);
  });
  test('unsupported platform throws', () => {
    expect(() => buildVerifyCommands({ platform: 'linux', target: 'x' })).toThrow(/unsupported platform/);
  });
});

describe('findSigntool', () => {
  test('honours SIGNTOOL_PATH', () => {
    expect(findSigntool({ SIGNTOOL_PATH: 'D:\\st.exe' })).toBe('D:\\st.exe');
  });
  test('falls back to signtool on PATH when no SDK is present', () => {
    const orig = process.env.PROGRAMFILES_X86;
    expect(findSigntool({})).toMatch(/signtool(\.exe)?$/);
    if (orig !== undefined) process.env.PROGRAMFILES_X86 = orig;
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `cd E:/repos/AALS && npx jest app/scripts/verify-signature.test.js`
Expected: FAIL with "Cannot find module './verify-signature'".

- [ ] **Step 3: Implement**

Create `E:/repos/AALS/app/scripts/verify-signature.js`:

```js
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SDK_BIN = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';

function buildVerifyCommands({ platform, target, signtoolPath }) {
  if (platform === 'darwin') {
    if (target.endsWith('.dmg')) {
      return [
        { cmd: 'codesign', args: ['--verify', '--verbose=2', target] },
        { cmd: 'spctl', args: ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', target] },
        { cmd: 'xcrun', args: ['stapler', 'validate', target] },
      ];
    }
    return [
      { cmd: 'codesign', args: ['--verify', '--deep', '--strict', '--verbose=2', target] },
      { cmd: 'spctl', args: ['--assess', '--type', 'execute', '--verbose=4', target] },
      { cmd: 'xcrun', args: ['stapler', 'validate', target] },
    ];
  }
  if (platform === 'win32') {
    return [{ cmd: signtoolPath || 'signtool', args: ['verify', '/pa', '/v', target] }];
  }
  throw new Error(`unsupported platform: ${platform}`);
}

function findSigntool(env) {
  if (env.SIGNTOOL_PATH) return env.SIGNTOOL_PATH;
  const base = env.PROGRAMFILES_X86 ? path.join(env.PROGRAMFILES_X86, 'Windows Kits', '10', 'bin') : SDK_BIN;
  if (fs.existsSync(base)) {
    const versions = fs.readdirSync(base).filter((d) => /^10\./.test(d)).sort().reverse();
    for (const v of versions) {
      const p = path.join(base, v, 'x64', 'signtool.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'signtool';
}

function verify({ platform, target, allowUnsigned, env }) {
  if (allowUnsigned) {
    console.warn(`[verify-signature] --allow-unsigned: skipping verification of ${target}`);
    return 0;
  }
  if (!fs.existsSync(target)) {
    console.error(`[verify-signature] target not found: ${target}`);
    return 1;
  }
  const signtoolPath = platform === 'win32' ? findSigntool(env) : undefined;
  for (const { cmd, args } of buildVerifyCommands({ platform, target, signtoolPath })) {
    console.log(`> ${cmd} ${args.join(' ')}`);
    const res = spawnSync(cmd, args, { stdio: 'inherit' });
    if (res.error) {
      console.error(`[verify-signature] ${cmd} failed to start: ${res.error.message}`);
      return 1;
    }
    if (res.status !== 0) return res.status || 1;
  }
  console.log(`[verify-signature] OK: ${target}`);
  return 0;
}

module.exports = { buildVerifyCommands, findSigntool, verify };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const get = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const target = get('--target');
  if (!target) {
    console.error('usage: verify-signature.js --target <path> [--platform darwin|win32] [--allow-unsigned]');
    process.exit(2);
  }
  const platform = get('--platform') || process.platform;
  process.exit(verify({ platform, target, allowUnsigned: argv.includes('--allow-unsigned'), env: process.env }));
}
```

Note: the test for `findSigntool({})` on Linux or without SDK returns `'signtool'`; on Windows with SDK
it returns the SDK path, which also matches the regex.

- [ ] **Step 4: Run tests to pass**

Run: `cd E:/repos/AALS && npx jest app/scripts/verify-signature.test.js`
Expected: PASS, 6 tests.

- [ ] **Step 5: Run it against the unsigned Windows build (local check)**

Run: `cd E:/repos/AALS/app && npm run verify:signature -- --target "dist/Agentic Assembly Line Setup 0.1.0.exe"`
Expected: `signtool verify` reports the file is not signed and the script exits 1 (this is correct for an
unsigned build). Then run: `cd E:/repos/AALS/app && npm run verify:signature -- --target "dist/Agentic Assembly Line Setup 0.1.0.exe" --allow-unsigned`
Expected: warning line and exit 0. Confirm with `echo $?`.

- [ ] **Step 6: Commit**

```bash
cd E:/repos/AALS && git add app/scripts/verify-signature.js app/scripts/verify-signature.test.js && git commit -m "feat(app): add signature verification script for codesign, spctl, and signtool

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Release workflow (release-desktop.yml)

**Files:** Create `.github/workflows/release-desktop.yml`

The workflow builds on tags and on manual dispatch, uploads artifacts, and never publishes a release.
All run steps use `shell: bash` (Git Bash on the Windows runner). Secrets are only exposed to the
jobs that need them through per-platform env.

- [ ] **Step 1: Write the workflow**

Create `E:/repos/AALS/.github/workflows/release-desktop.yml`:

```yaml
name: release-desktop

on:
  push:
    tags: ['v*']
  workflow_dispatch:

permissions:
  contents: read

jobs:
  build:
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: windows-latest
            platform: win
          - os: macos-latest
            platform: mac
    runs-on: ${{ matrix.os }}
    defaults:
      run:
        shell: bash
        working-directory: app
    env:
      REQUIRE_SIGNING: ${{ startsWith(github.ref, 'refs/tags/v') && '1' || '0' }}
      CSC_LINK: ${{ matrix.platform == 'mac' && secrets.CSC_LINK || '' }}
      CSC_KEY_PASSWORD: ${{ matrix.platform == 'mac' && secrets.CSC_KEY_PASSWORD || '' }}
      APPLE_API_KEY_ID: ${{ secrets.APPLE_API_KEY_ID }}
      APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
      APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
      APPLE_ID: ${{ secrets.APPLE_ID }}
      APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
      AZURE_TENANT_ID: ${{ matrix.platform == 'win' && secrets.AZURE_TENANT_ID || '' }}
      AZURE_CLIENT_ID: ${{ matrix.platform == 'win' && secrets.AZURE_CLIENT_ID || '' }}
      AZURE_CLIENT_SECRET: ${{ matrix.platform == 'win' && secrets.AZURE_CLIENT_SECRET || '' }}
      AZURE_TS_ENDPOINT: ${{ vars.AZURE_TS_ENDPOINT }}
      AZURE_TS_ACCOUNT: ${{ vars.AZURE_TS_ACCOUNT }}
      AZURE_TS_PROFILE: ${{ vars.AZURE_TS_PROFILE }}
      AZURE_PUBLISHER_NAME: ${{ vars.AZURE_PUBLISHER_NAME }}
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
          cache-dependency-path: app/package-lock.json

      - run: npm ci

      - name: Write App Store Connect API key
        if: matrix.platform == 'mac'
        env:
          APPLE_API_KEY_P8: ${{ secrets.APPLE_API_KEY_P8 }}
        run: |
          if [ -n "$APPLE_API_KEY_P8" ] && [ -n "$APPLE_API_KEY_ID" ]; then
            mkdir -p "$RUNNER_TEMP/keys"
            KEY_PATH="$RUNNER_TEMP/keys/AuthKey_${APPLE_API_KEY_ID}.p8"
            printf '%s' "$APPLE_API_KEY_P8" | base64 --decode > "$KEY_PATH"
            echo "APPLE_API_KEY=$KEY_PATH" >> "$GITHUB_ENV"
          fi

      - name: Build
        run: node scripts/build-dist.js --platform ${{ matrix.platform }}

      - name: Verify signature
        run: |
          if [ "${{ matrix.platform }}" = "mac" ]; then
            TARGET=$(ls -d dist/mac*/*.app | head -n 1)
            PLATFORM=darwin
          else
            TARGET=$(ls dist/*Setup*.exe | head -n 1)
            PLATFORM=win32
          fi
          ALLOW=""
          if [ "$REQUIRE_SIGNING" != "1" ]; then ALLOW="--allow-unsigned"; fi
          node scripts/verify-signature.js --platform "$PLATFORM" --target "$TARGET" $ALLOW

      - uses: actions/upload-artifact@v4
        with:
          name: desktop-${{ matrix.platform }}
          if-no-files-found: error
          path: |
            app/dist/*.exe
            app/dist/*.dmg
            app/dist/*.zip
            app/dist/*.yml
            app/dist/*.blockmap
```

Note: the `.app` glob uses `dist/mac*/` which matches `dist/mac`, `dist/mac-arm64`, `dist/mac-universal`.
If the arm64 and x64 builds both produce an `.app`, the first match is verified; both are signed by the
same identity, so this is sufficient for the gate.

Also note: the verify step's `verify-signature.js` on the Windows runner is invoked by node with
`--platform win32`, which uses `findSigntool(process.env)`, which finds the Windows SDK installed on
GitHub's windows-latest image.

- [ ] **Step 2: Validate YAML syntax**

Run: `cd E:/repos/AALS && node -e "const fs=require('fs');const s=fs.readFileSync('.github/workflows/release-desktop.yml','utf8');if(/[^\x00-\x7F]/.test(s))throw new Error('non-ascii');console.log('ascii ok, bytes', s.length)"`
Expected: `ascii ok, bytes <n>`.
If `js-yaml` is available in the root node_modules (check with `node -e "require('js-yaml')"`), also run
`node -e "require('js-yaml').load(require('fs').readFileSync('.github/workflows/release-desktop.yml','utf8'));console.log('yaml ok')"`
Expected: `yaml ok`.

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add .github/workflows/release-desktop.yml && git commit -m "ci(release): add tag-triggered desktop build with signing and verification

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Full verification and handoff

**Files:** none modified unless a check fails.

- [ ] **Step 1: Run the full test suite from the repo root**

Run: `cd E:/repos/AALS && npx jest`
Expected: all previously passing suites still pass; the three new suites
(`app/scripts/generate-icons.test.js`, `app/scripts/build-dist.test.js`,
`app/scripts/verify-signature.test.js`) pass. Report the summary line exactly. Do not treat exit 0
alone as proof: read the "Tests:" count.

- [ ] **Step 2: ASCII check across all files this plan touched**

Run: `cd E:/repos/AALS && for f in docs/release/signing.md app/electron-builder.json app/scripts/generate-icons.js app/scripts/build-dist.js app/scripts/verify-signature.js app/scripts/*.test.js app/build/entitlements.mac.plist app/build/entitlements.mac.inherit.plist .github/workflows/release-desktop.yml app/package.json; do grep -nP '[^\x00-\x7F]' "$f" && echo "NON-ASCII in $f"; done; echo done`
Expected: only `done` printed.

- [ ] **Step 3: Unsigned build end-to-end (Windows host)**

Run: `cd E:/repos/AALS/app && npm run dist:win` with the signing env vars unset.
Expected: `UNSIGNED` warning, exe produced. Then `npm run verify:signature -- --target "dist/Agentic Assembly Line Setup 0.1.0.exe" --allow-unsigned` exits 0.

- [ ] **Step 4: Confirm that REQUIRE_SIGNING=1 fails closed**

Run: `cd E:/repos/AALS/app && REQUIRE_SIGNING=1 node scripts/build-dist.js --platform win; echo "exit=$?"`
Expected: error message containing `AZURE_TENANT_ID` and `exit=1`, with no build started.

- [ ] **Step 5: Owner hand-off**

Report to the owner: the runbook path, the list of secrets and variables from the Seam Contracts section,
and the statement that the signed path is unverified until the owner supplies credentials. Signed build
verification requires macOS (codesign/spctl/notarytool) and the Azure account. Do not claim signed
artifacts were produced unless the owner has run the release workflow with secrets present.

---

## Self-Review Checklist (for the executor)

- Every file in the File Map exists after execution (or is listed as modified).
- No placeholder strings remain except the pre-existing `publish` block owned by the updater plan.
- All `require` paths in scripts resolve (generate-icons, build-dist, verify-signature).
- Commit messages carry the Co-Authored-By line.
