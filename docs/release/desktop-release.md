# Desktop Release Runbook

Scope: cutting a desktop release of the Electron app in `app/` through the `release-desktop`
GitHub Actions workflow and publishing the update feed to the Raspberry Pi. Signing certificate
acquisition is in `docs/release/signing.md`. Feed hosting and cache rules are in
`docs/deploy/releases-cloudflare.md`.

CI cannot reach the Pi and holds no SSH or deploy secrets. CI builds, validates, and attaches
artifacts to a DRAFT GitHub Release. The owner publishes to the Pi by hand.

## 1. Cut a version

From a feature branch (never main), with a clean working tree:

```powershell
npm --prefix app run release:bump -- 0.1.1 --dry-run
npm --prefix app run release:bump -- 0.1.1
git push origin <branch> v0.1.1
```

The bump commits only `app/package.json` and `app/package-lock.json`, then creates the annotated
tag `v0.1.1`. The tag push starts the `release-desktop` workflow. The workflow fails if the tag
does not match the app version.

## 2. What CI does

- `build` (win and mac): runs `npx jest app/scripts`, builds, verifies signatures, uploads artifacts.
  On tags `REQUIRE_SIGNING=1`, so missing signing secrets fail the build (fail closed). A
  `workflow_dispatch` run is an unsigned dry run and creates no release.
- `release` (tags only): downloads both artifact sets, validates the feed against the files with
  `node scripts/upload-release.js --artifacts app/dist-release --channel latest` (dry run, nothing
  is published), writes `SHA256SUMS.txt`, and creates draft release `v0.1.1`.

## 3. Review the draft

```powershell
gh release download v0.1.1 --dir "$env:TEMP\aal-v0.1.1"
Get-FileHash -Algorithm SHA256 "$env:TEMP\aal-v0.1.1\*.exe"
```

Expected: each hash matches its line in `SHA256SUMS.txt`.

## 4. Publish the feed to the Pi (owner step)

On the Pi (or from a machine with disk access to `RELEASES_DIR`), with the downloaded assets in a
folder:

```bash
node scripts/upload-release.js --artifacts <dir> --channel latest
RELEASES_DIR=/srv/aal/releases node scripts/upload-release.js --artifacts <dir> --channel latest --apply
curl -I https://api.greensidegaming.org/releases/latest.yml
```

The first command is a dry run. `--apply` copies binaries first and the feed yml last. Installed
apps read `https://api.greensidegaming.org/releases/latest.yml`; this step is what makes the update
visible to them. Alternative: scp or rsync the same files, binaries before `latest*.yml`.

Publishing the GitHub draft (`gh release edit v0.1.1 --draft=false`) is optional and does not
affect the updater.

## 5. Unsigned builds

Do not publish an unsigned build to customers. Tag builds fail without signing secrets, so an
unsigned tag build should not occur; unsigned artifacts come only from manual dispatch runs.

## 6. Recover a failed release

```powershell
gh release delete v0.1.1 --yes --cleanup-tag
```

Fix the cause and repeat section 1 with a corrected commit. Versioned binaries on the Pi are
immutable: `upload-release.js` refuses to overwrite a file with different content, so bump the
version instead of re-publishing the same one.
