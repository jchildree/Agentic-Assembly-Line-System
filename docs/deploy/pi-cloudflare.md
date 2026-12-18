# Deploy runbook: Raspberry Pi behind a Cloudflare Tunnel

Target: https://api.greensidegaming.org (API, web client at `/web`, update feed at
`/releases/`). The Pi runs one Docker container; Cloudflare reaches it through an outbound
`cloudflared` tunnel, so no router port forwarding is needed. Neon holds the money ledger and
tenant state; the Pi disk holds run snapshots and release artifacts.

Prereqs: 64-bit Raspberry Pi OS (arm64), SSH access, a Neon project, an Auth0 tenant, a Stripe
account (TEST mode until the go-live gate), the greensidegaming.org zone on Cloudflare.

## 1. Pi setup

    sudo apt-get update && sudo apt-get install -y ca-certificates curl ufw git
    curl -fsSL https://get.docker.com | sudo sh
    sudo usermod -aG docker $USER      # log out and in again
    sudo mkdir -p /opt/aal/runs /opt/aal/releases && sudo chown -R 1000:1000 /opt/aal/runs /opt/aal/releases

The container runs as the `node` user (uid 1000); the bind-mounted directories must be owned
by uid 1000.

## 2. Firewall

    sudo ufw default deny incoming
    sudo ufw default allow outgoing
    sudo ufw allow ssh
    sudo ufw enable

Do not open 8080. The compose file binds the container to 127.0.0.1 only, so the origin is
reachable solely through the tunnel. This is required: the server trusts `CF-Connecting-IP`
when `AAL_TRUST_PROXY=cloudflare`, and a directly reachable origin would let clients spoof it
and evade rate limits.

## 3. Environment

Create `/opt/aal/aal.env` (mode 0600, owner your user) from `.env.production.example`. The
production variables are:

| Variable | Notes |
|----------|-------|
| `NODE_ENV=production` | Fails closed without auth config |
| `PORT=8080` | |
| `DATABASE_URL` | Neon pooled string, `sslmode=require` |
| `STORAGE_BACKEND=postgres` | |
| `JWT_SECRET` or `AUTH0_DOMAIN` + `AUTH0_AUDIENCE` | Auth0 preferred |
| `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` | |
| `AAL_TRUST_PROXY=cloudflare` | Only valid behind the tunnel |
| `AAL_CORS_ORIGINS` | Comma-separated allowed origins |
| `APP_BASE_URL=https://api.greensidegaming.org` | Checkout return URLs |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Real adapters are the default |
| `AAL_MARGIN_MULTIPLIER=1.15` | Must be >= 1 |
| `RELEASES_DIR=/data/releases` | Volume `/opt/aal/releases` |
| `SENTRY_DSN` | Optional error reporting |

## 4. Deploy

    git clone <repo> /opt/aal/src && cd /opt/aal/src
    docker compose -f infra/docker-compose.pi.yml --env-file /opt/aal/aal.env build
    docker compose -f infra/docker-compose.pi.yml --env-file /opt/aal/aal.env run --rm api npm run db:migrate
    docker compose -f infra/docker-compose.pi.yml --env-file /opt/aal/aal.env up -d
    docker compose -f infra/docker-compose.pi.yml ps       # STATUS becomes "healthy"

Run `npm run db:migrate` (above) against the Neon `DATABASE_URL` on every deploy before
`up -d`. Migrations are append-only and idempotent. Restart policy is `unless-stopped`, so the
container returns after a Pi reboot. Logs are rotated by Docker (json-file, 10 MB x 5).

## 5. Cloudflare Tunnel

    curl -L -o cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb
    sudo dpkg -i cloudflared.deb
    cloudflared tunnel login
    cloudflared tunnel create aal-api
    cloudflared tunnel route dns aal-api api.greensidegaming.org
    sudo mkdir -p /etc/cloudflared
    sudo cp infra/pi/cloudflared-config.yml /etc/cloudflared/config.yml   # edit <TUNNEL_ID>
    sudo cloudflared service install
    sudo systemctl enable --now cloudflared

Ingress maps api.greensidegaming.org to http://localhost:8080.

Cloudflare dashboard settings:

- SSL/TLS mode: Full. Tunnel traffic is encrypted to Cloudflare; the local hop is loopback.
- WAF custom rule: action Skip for `POST /stripe/webhook`, so Stripe deliveries are never
  challenged. Add a rate-limit rule on `/auth/` paths as a second layer.
- Cache rules: already defined in `config/cloudflare/releases-cache-rules.json`; apply with
  `npm run cf:release-rules` (see `docs/deploy/releases-cloudflare.md`). `/health` and API
  paths must never be cached.
- Real client IP: the server reads `CF-Connecting-IP` (`AAL_TRUST_PROXY=cloudflare`).

## 6. Verify (every deploy)

    node scripts/smoke-health.js https://api.greensidegaming.org --require-db --retries 10

See `docs/deploy/health-contract.md`. Also load https://api.greensidegaming.org/web/ and sign
in.

## 7. Backups

- Neon: use point-in-time restore (Neon console, Restore) and keep a `staging` branch for dry
  runs.
- Pi: back up `/opt/aal/runs` and `/opt/aal/releases` (for example a nightly `rsync` or
  `restic` to another machine). Run snapshots are rebuildable; releases can be re-uploaded with
  `npm run release:upload`.

## 8. Rollback

    git -C /opt/aal/src checkout <previous-tag>
    docker compose -f infra/docker-compose.pi.yml --env-file /opt/aal/aal.env up -d --build

Keep migrations backward compatible for one release. To undo a migration, restore a Neon
point-in-time branch instead of editing tables by hand.

## Go-live gate (real money)

Do not switch Stripe to live keys until a TEST-mode top-up credited exactly once (replay the
webhook and confirm the balance does not double) and `/health` has reported `db: "up"` for 24
hours.

## Incident quick checks

- Everyone rate-limited as one IP: `AAL_TRUST_PROXY` unset, or traffic is not arriving via the
  tunnel.
- 502 from Cloudflare: `systemctl status cloudflared`, `docker compose ps`, then
  `docker logs` for the container.
- Webhooks failing: Stripe dashboard, endpoint, recent deliveries; check the WAF skip rule.
