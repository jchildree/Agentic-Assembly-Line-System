# Health Contract

`GET /health` on the canonical server (`orchestrator/server.js`). Public, unauthenticated,
exempt from rate limiting. Served at https://api.greensidegaming.org/health (Raspberry Pi
behind a Cloudflare Tunnel). Used by the Cloudflare monitor, container/systemd health checks
and smoke tests.

## Response

| Condition | HTTP | Body |
|-----------|------|------|
| File backend, or postgres reachable | 200 | `{"ok":true,"version":"<pkg version>","gateway":"up|down|unconfigured","db":"up|skipped"}` |
| `STORAGE_BACKEND=postgres` and `SELECT 1` fails or times out | 503 | `{"ok":false,"version":"<pkg version>","gateway":"...","db":"down"}` |

- `db` is `skipped` for the file backend, `up` or `down` for postgres.
- `gateway` reflects `GATEWAY_URL` only. A down gateway never changes the status code.
- `ok` is `false` exactly when the response is 503.

## Guarantees

- The body never contains error text, hostnames, connection strings or stack traces.
- The DB probe is bounded at 1 s (`DEFAULT_DB_TIMEOUT_MS` in `orchestrator/health.js`) and the
  gateway probe at 3 s. They run in parallel; worst-case latency is about 3 s, so a monitor
  timeout should be at least 5 s.
- The probe is `store.ping()` (postgres: `SELECT 1` on the pool). Boot-time backend validation
  (`STORAGE_BACKEND`, `DATABASE_URL`) lives in `orchestrator/storage/index.js`.

## Cloudflare

- Keep `/health` out of any Cloudflare Access or WAF rule that requires authentication.
- Monitor expects HTTP 200 and `"ok":true`. Do not cache `/health` at the edge.

## Changing this contract

Update `orchestrator/health.js`, `orchestrator/test/health.test.js` and this document together.
