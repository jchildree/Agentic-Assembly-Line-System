# Failover runbook: Pi down, Render takes over

Primary production is the Pi behind a Cloudflare Tunnel (`docs/deploy/pi-cloudflare.md`). Render
(`aal-backend`, root `render.yaml`, Docker) is the warm standby. This note covers when to fail
over, how, and how to go back.

Neon is shared. The money ledger and tenant state live there, so both hosts see the same data.
That makes failover a routing change, not a data migration.

## What survives and what does not

| Item | On Render during failover |
|------|---------------------------|
| Wallet, ledger, tenants, Stripe credits | Yes (Neon) |
| Auth0 logins | Yes, if `AUTH0_*` vars are set |
| Stripe webhook | Yes, same domain, no endpoint change |
| In-flight run snapshots (`/opt/aal/runs`) | No, they stay on the Pi disk. Affected runs restart from the user's side |
| Update feed (`/releases/`) | No, artifacts live on the Pi disk. Installed apps skip the update check until the Pi returns |
| Download page installers | Same as the update feed |

An outage of a few hours costs nothing durable. For a longer outage, upload the current release
with `npm run release:upload` against a Render disk or object store (not set up today).

## Standby readiness (check monthly)

The `aal-backend` service must be able to boot at any time. In the Render dashboard:

- Start: Docker, `./Dockerfile` (blueprint `render.yaml`), or `node orchestrator/server.js`.
- `NODE_ENV=production`
- `DATABASE_URL`: the same Neon pooled string as the Pi. `STORAGE_BACKEND` unset (it follows
  `DATABASE_URL`).
- `AUTH0_DOMAIN`, `AUTH0_AUDIENCE` (`https://api.greensidegaming.org`), `AUTH0_CLIENT_ID`,
  `AUTH0_CLIENT_SECRET`. Keep `JWT_SECRET` (32+ characters) as well.
- `APP_BASE_URL=https://api.greensidegaming.org`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (same values as the Pi).
- `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. Without them the server refuses to
  boot unless `AAL_ADAPTERS=stub`. Stub mode returns fake output, so it is not a failover state.
- `AAL_TRUST_PROXY`: `cloudflare` if traffic still arrives through the Cloudflare proxy (see
  step 3), otherwise `xff`. Leave it unset only if you accept that rate limits see one client.

Check that the standby boots: open `https://aal-backend.onrender.com/health`. Expect
`{"ok":true,...,"db":"up"}`. Do not leave it in stub mode as the long-term standby; a standby
that cannot serve real runs is not a standby.

Run only one live host at a time against the ledger. Two hosts accepting traffic at once is
untested for the daily ceiling and in-process caps.

## Decide to fail over

Fail over when all of these hold:

1. `curl https://api.greensidegaming.org/health` fails or returns 502/522 for more than 10
   minutes.
2. On the Pi (or by calling someone who can reach it): `systemctl status cloudflared` and
   `docker compose -f infra/docker-compose.pi.yml ps` cannot be fixed in a few minutes. Power
   or home internet down is the usual cause.
3. `https://aal-backend.onrender.com/health` returns `ok:true` and `db:"up"`.

If the Pi is only restarting, wait. Failover and failback are each a DNS change plus a
propagation wait.

## Fail over

1. Render: Settings, Custom Domains, add `api.greensidegaming.org`. Render shows the DNS target.
2. Cloudflare, DNS: change the `api` record from the tunnel (CNAME to `<TUNNEL_ID>.cfargotunnel.com`)
   to a CNAME for the Render target. Keep the orange proxy on so the WAF rules and the Stripe
   skip rule still apply. Note the tunnel record's old value first.
3. If the proxy stays on, set `AAL_TRUST_PROXY=cloudflare` on Render. If you switch the record
   to DNS-only, use `xff`.
4. SSL/TLS mode: stay on Full (strict if Render's certificate has issued). Render needs its
   certificate verified before the proxied hostname works.
5. Verify:

       node scripts/smoke-health.js https://api.greensidegaming.org --require-db --retries 10

   Then sign in at `https://api.greensidegaming.org/web/`.
6. Stripe: in the dashboard, check recent deliveries to `/stripe/webhook` return 200. Failed
   deliveries retry on their own, and the ledger credits each event once.
7. Tell users if runs in flight were lost.

## Fail back to the Pi

1. Fix the Pi and confirm `docker compose ... ps` shows `healthy` and `cloudflared` is active.
   Test it on its own first if you can reach it locally: `curl http://127.0.0.1:8080/health`.
2. Run `npm run db:migrate` from the Pi if any migrations shipped during the outage.
3. Cloudflare DNS: restore the `api` record to the tunnel CNAME you noted.
4. Run the smoke check again, then in Render remove the custom domain from `aal-backend` so
   Render stops answering for it.
5. Re-upload any releases published during the outage with `npm run release:upload`.

## After an incident

- Record the outage start and end, cause and what failed over cleanly.
- If failover was slow, note which step cost the time and fix that step.
- Re-check standby readiness.

## Known gaps

- No automatic failover. The DNS switch is manual.
- No standing alert on `/health`. Add an uptime monitor (for example Cloudflare Health Checks or
  an external pinger) that notifies you; otherwise you learn about an outage from users.
- The update feed and run snapshots are Pi-only.
