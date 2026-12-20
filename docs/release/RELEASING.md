# Releasing the desktop app (checklist)

Short checklist. Step-by-step detail lives in `docs/release/desktop-release.md`; signing in
`docs/release/signing.md`; feed hosting and cache rules in `docs/deploy/releases-cloudflare.md`.
Hosted service deploys are not covered here.

## Preconditions

- [ ] On a feature branch (never main), clean working tree (`git status` shows nothing).
- [ ] Full Jest suite passes: `npx jest --runInBand` (needs the test Postgres, see CLAUDE.md).
- [ ] `node --test web/test/download-feed.test.mjs` passes and `npm run build:web` prints `web/ OK`.
- [ ] Signing secrets present in the release environment (signing.md). Tag builds fail without them.

## Version bump and tag

```powershell
npm --prefix app run release:bump -- 0.1.1 --dry-run
npm --prefix app run release:bump -- 0.1.1
git push origin <branch> v0.1.1
```

The dry run writes nothing. The real run commits `app/package.json` and `app/package-lock.json` and
creates annotated tag `v0.1.1`. The tag push starts `release-desktop`, which builds, validates the
feed and creates a DRAFT GitHub release.

## Verify the draft and publish the feed

```powershell
gh release download v0.1.1 --dir "$env:TEMP\aal-v0.1.1"
```

Then on the Pi (owner step, see desktop-release.md section 4):

```bash
node scripts/upload-release.js --artifacts <dir> --channel latest
RELEASES_DIR=/srv/aal/releases node scripts/upload-release.js --artifacts <dir> --channel latest --apply
curl -sS https://api.greensidegaming.org/releases/latest.yml
curl -sSI https://api.greensidegaming.org/web/download.html
```

- [ ] `version` in `latest.yml` and `latest-mac.yml` equals the tag version.
- [ ] `sha512` for each installer matches a locally hashed copy (docs/install.md, checksum section).
- [ ] The download page lists the new version for Windows and both macOS architectures.
- [ ] First-run wording in `web/download.html` and `docs/install.md` still matches.

Keep a copy of each published feed as `latest-<version>.yml` and `latest-mac-<version>.yml` in a
`archive/` folder next to the feed (not served to the updater) so rollback has a source.

## Rollback and pulling a bad release

Installed apps read only the feed on the Pi, so the feed is the lever that matters.

- Feed edit: copy the last good `latest.yml` and `latest-mac.yml` from `archive/` over the live
  files, binaries remain. Versioned binaries are immutable and never overwritten.
- Feed delete: remove both yml files to stop all update offers. Downloads from the page then show
  "temporarily unavailable" until a good feed is back.
- Purge the Cloudflare cache for `/releases/latest.yml` and `/releases/latest-mac.yml` after any
  feed change (they should bypass the cache already; purge anyway).
- GitHub release: set the bad release to draft or pre-release. This only changes what GitHub shows
  publicly; it does not affect installed apps.
- Hotfix: installed apps do not downgrade. Cut the next patch version carrying the previous code.
- Failed CI release: `gh release delete v0.1.1 --yes --cleanup-tag`, fix, re-bump (desktop-release.md section 6).
