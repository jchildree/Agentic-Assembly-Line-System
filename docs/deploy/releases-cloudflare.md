# Releases: update feed and Cloudflare rules

Scope: the Electron update feed served by `orchestrator/server.js` at
`https://api.greensidegaming.org/releases/<file>`. The host is a Cloudflare
Tunnel to the owner's Raspberry Pi; the server is not moved at launch.

## Layout

| Item | Value |
|------|-------|
| Feed base | `https://api.greensidegaming.org/releases/` |
| Feed files | `latest.yml`, `latest-mac.yml` (stable); `beta.yml`, `beta-mac.yml` (beta) |
| Installers | `.exe`, `.dmg`, `.zip`, each with version in the name, plus `.blockmap` |
| Origin directory | env `RELEASES_DIR`, a local disk path on the Pi (for example `/srv/aal/releases`); local default `app/dist` |
| Methods | GET and HEAD only; others return 405 |

## Cache policy

- `*.yml`: origin `Cache-Control: no-cache, must-revalidate`; Cloudflare bypasses the edge cache.
- Versioned binaries and blockmaps: origin `Cache-Control: public, max-age=31536000, immutable`; Cloudflare caches with edge TTL 1 year (override origin).
- Versioned names mean a new release never collides with an old cached binary. The publish script refuses to overwrite a binary with different bytes.
- Cloudflare caches individual files up to a plan-dependent size limit (512 MB on Free, Pro and Business at time of writing). Confirm the largest installer is under the limit before relying on edge caching; larger files are still served from origin through the tunnel.

## Release flow

1. Build installers with electron-builder into a clean artifacts directory (signed per s6 signing-notarization).
2. Dry run: `npm run release:upload -- --artifacts <dir> --channel latest` (or `beta`). Read the plan. Exit 1 means a feed does not match the files on disk.
3. Publish on the Pi: add `--apply` and set `RELEASES_DIR` (or pass `--releases <dir>`). Binaries and blockmaps are copied first and the feed yml last, so the feed never points at a missing file. Writes use a temp file then rename.
4. Verify: `curl -I https://api.greensidegaming.org/releases/latest.yml` shows `cache-control: no-cache, must-revalidate`; `curl -I https://api.greensidegaming.org/releases/<installer>` shows `immutable`.

## Cloudflare rules

The tunnel hostname is proxied by Cloudflare, so cache rules apply.

1. Dry run: `npm run cf:release-rules` prints `config/cloudflare/releases-cache-rules.json`.
2. Read the zone's current `http_request_cache_settings` entrypoint ruleset (GET on the same API URL as the script) and merge any existing rules into the JSON first. The apply step is a PUT that replaces the whole phase ruleset.
3. Apply: set `CF_ZONE_ID` and `CF_API_TOKEN` (token scope: Zone Rulesets Edit for this zone only), then `npm run cf:release-rules -- --apply`.
4. Purge the edge cache for `/releases/latest.yml` and the beta feed after any feed change if an older copy was cached before the rule existed.

## Owner items to confirm at deploy

- The Cloudflare Tunnel public hostname `api.greensidegaming.org` routes to the Pi server port.
- `RELEASES_DIR` exists on the Pi and is writable by the publishing user.
- Zone ID and an API token scoped to that zone exist; the token is stored only in a secret store, never in the repo.
- Whether the beta channel is published publicly at launch.
- Publish target is the Pi local disk; Cloudflare R2 is not in use.
