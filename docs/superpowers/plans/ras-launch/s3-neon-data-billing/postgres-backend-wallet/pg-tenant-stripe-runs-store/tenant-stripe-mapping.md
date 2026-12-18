# Postgres Tenant Store with Stripe Customer Mapping Implementation Plan

> OVERRIDE (wave 3): runs in the SERVER lane after X1. `orchestrator/server.js`, `services.js`, `api-router.js` have changed (async buildDeps, auth routes, adapters, releases, tenant-scoped runs from X1). Adapt to current code. Do not add a migration; 0003_stripe_customers.sql exists. Money module is `orchestrator/money-math.js`.

> For agentic workers: execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking. Run every command from `E:\repos\AALS` in PowerShell 7. Stop and report if any pre-flight check in Task 0 fails.

**Plan ID:** ras-launch / s3-neon-data-billing / postgres-backend-wallet / pg-tenant-stripe-runs-store / tenant-stripe-mapping
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing on Neon)
**Estimated size:** ~80k execution tokens (leaf, single session)
**Branch:** create a feature branch from the current branch before Task 1 (never commit on `main`).

---

## Goal

Replace the flat-file tenant store (`orchestrator/tenant-store.js`) with a Postgres-backed tenant store
(`orchestrator/storage/pg-tenant-store.js`, factory `createPgTenantStore(pool)`) that persists the
Stripe customer to tenant mapping and the per-tenant subscription tier in Neon. Resolution of a Stripe
customer to a tenant must fail closed: an unmapped customer resolves to `null`, and a customer mapped to
tenant A can never resolve to tenant B. Because the database surface is async, convert the Stripe webhook
core (`orchestrator/stripe-webhook.js`) and its HTTP edge (`orchestrator/stripe-webhook-endpoint.js`) to
async, and convert the one synchronous caller of the tenant store (`orchestrator/services.js`,
`createTopUp`) so it cannot send a Promise to Stripe as a customer id.

## Scope

In scope:
- `pg` runtime dependency added to `package.json` (no `pg` dependency exists today).
- `orchestrator/storage/pg-tenant-store.js` with `linkCustomer`, `resolveTenantByStripeCustomer`,
  `resolveTenant` (alias), `setTier`, `tierOf`, `customerIdFor`. All methods return Promises.
- Unit tests with an in-memory fake pool (always run) and an integration test against a real Postgres
  gated on `DATABASE_URL_TEST` (skipped when unset).
- Async conversion of `handleStripeEvent` and the webhook HTTP handler, including `await` on every
  tenant-store and wallet call.
- Async conversion of `createTopUp` in `orchestrator/services.js` and its tests.

Out of scope (owned by other plans, see Seams):
- The DDL, `schema_migrations` table and migration runner (storage-interface-schema plan).
- The Postgres wallet implementation `orchestrator/storage/pg-wallet.js` (pg-pool-wallet-ledger plan).
- Wiring `createPgTenantStore` into `orchestrator/server.js` and the flat-file migration script
  (server-wiring-data-migration plan). This leaf does NOT edit `orchestrator/server.js`.
- Deleting `orchestrator/tenant-store.js`. It stays in place, unused by the Postgres path, until the
  server-consolidation plan removes the flat-file path.
- Runs ledger (`runs` table) store. That is a sibling leaf in the same parent folder.

---

## Seam contracts

### Inputs this plan needs (must exist before Task 1)

| Input | Owner plan | Exact shape this leaf relies on |
|---|---|---|
| Migration runner | storage-interface-schema / neon-schema-migrations | `orchestrator/storage/migrator.js` exports `runMigrations(client, dir, { log })`; `client` is any object with `async query(text, params)` returning `{ rows }`. |
| Migration directory | storage-interface-schema | `orchestrator/storage/migrations/` containing `0001_tenants.sql` and `0003_stripe_customers.sql`. |
| Table `tenants` | storage-interface-schema (0001) | `tenant_id TEXT PRIMARY KEY` (slug CHECK `^[A-Za-z0-9][A-Za-z0-9_-]*$`, 1-128 chars), `display_name TEXT NOT NULL DEFAULT ''`, `tier TEXT NOT NULL DEFAULT 'trial'`, `created_at`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`. |
| Table `stripe_customers` | storage-interface-schema (0003) | `stripe_customer_id TEXT PRIMARY KEY` (1-255 chars), `tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Index on `tenant_id`. |
| Tenant context | existing repo code (ADR-021) | `createTenantContext(tenantId)` in `orchestrator/tenant-scope.js` returns a frozen `{ tenantId, scopedPath }` or throws `TenantScopeError`. |
| Wallet adapter | existing `orchestrator/wallet.js` now; pg wallet later | `wallet.creditWallet(baseRunsDir, tenantContext, { amountUsd, stripeRef, idemKey })`. The composition root adapts the Postgres wallet to this exact positional signature (pg-pool-wallet-ledger plan). This leaf awaits the result whether sync or async. |
| `DATABASE_URL_TEST` | developer / CI | Disposable Postgres (local container or Neon branch). Must differ from `DATABASE_URL`. Integration test only. |

Task 0 verifies these inputs by reading the files. If the column is named anything other than
`stripe_customer_id`, or `tenants.tier` is missing, STOP and report: do not invent a different schema.

### Outputs this plan provides (frozen names)

| Output | Consumers | Contract |
|---|---|---|
| `createPgTenantStore(pool)` in `orchestrator/storage/pg-tenant-store.js` | server-wiring plan (composition root), tests | Returns `{ linkCustomer, resolveTenantByStripeCustomer, resolveTenant, setTier, tierOf, customerIdFor }`. Every method returns a Promise. |
| `resolveTenantByStripeCustomer(customerId)` | webhook core, composition | Resolves to `createTenantContext(tenant_id)` or `null` when unmapped or when `customerId` is not a non-empty string. Never resolves to a context for a different tenant. |
| `resolveTenant` | `stripe-webhook.js` (contract unchanged name) | Identical function object to `resolveTenantByStripeCustomer`. |
| `setTier(tenantContext, { status, subscription })` | webhook core | Writes `tenants.tier = status` and `updated_at = now()`. Rejects if the tenant row does not exist (fail closed). Resolves to `{ status, updatedAt }`. |
| `tierOf(tenantId)` | composition (admin/status) | Resolves to `{ status, updatedAt }` or `null` if the tenant does not exist. |
| `customerIdFor(tenantId)` | `services.js` `createTopUp` | Resolves to the first mapped `stripe_customer_id` or `null`. |
| `handleStripeEvent(event, deps)` | `stripe-webhook-endpoint.js`, tests | Now `async`; resolves to the same result objects as before; rejects (instead of throwing synchronously) on fail-closed conditions. |
| `createStripeWebhookHandler(deps)` returned handler | HTTP route at composition | Unchanged signature and status-code contract (200 / 400 / 500). A rejected `resolveTenant`, `setTier`, or `creditWallet` becomes a 500. |
| `createTopUp(tenantContext, { amountUsd })` in `services.js` | `orchestrator/server.js` | Now `async`; rejects on the same error conditions. The server-wiring plan must `await` it. |

### Deliberate behavior changes (documented, tested)

1. The flat-file `setTier` stored `{ status, priceId, updatedAt }`. The `tenants` table has only `tier`,
   so this leaf stores the Stripe subscription `status` in `tenants.tier` and drops `priceId` from the
   Postgres surface. No code in the repo reads `priceId` (verified in Task 0).
2. `linkCustomer` now creates the `tenants` row if missing (the FK requires it) and refuses to rebind a
   customer already mapped to a different tenant. The flat-file store silently overwrote the mapping.
   The overwrite was a cross-tenant hazard; the refusal is intentional.
3. `tierOf` for a tenant that exists but never received a subscription event returns
   `{ status: 'trial', updatedAt }` (the column default), not `null`.

---

## File structure

| Action | Path | Responsibility |
|---|---|---|
| Create | `orchestrator/storage/pg-tenant-store.js` | Postgres tenant store factory |
| Create | `orchestrator/test/pg-tenant-store.test.js` | Unit tests against an in-memory fake pool, including cross-tenant isolation |
| Create | `orchestrator/test/pg-tenant-store.integration.test.js` | Real-Postgres tests, skipped unless `DATABASE_URL_TEST` is set |
| Modify | `orchestrator/stripe-webhook.js` | `handleStripeEvent` becomes async; awaits resolveTenant, setTier, creditWallet |
| Modify | `orchestrator/stripe-webhook-endpoint.js` | Awaits `handleStripeEvent` inside the existing try/catch |
| Modify | `orchestrator/test/stripe-webhook.test.js` | Await all calls; rejections instead of sync throws |
| Modify | `orchestrator/test/stripe-webhook-endpoint.test.js` | Add async-failure tests (DB error becomes 500) |
| Modify | `orchestrator/services.js` | `createTopUp` becomes async and awaits `customerIdFor` |
| Modify | `orchestrator/test/services.test.js` | Await `createTopUp` in existing tests; add a Promise-leak regression test |
| Modify | `package.json` | Add `"pg"` runtime dependency |
| Modify | `package-lock.json` | Regenerated by npm (not hand-edited) |
| Not touched | `orchestrator/tenant-store.js`, `orchestrator/server.js`, `orchestrator/tenant-scope.js` | See Scope |

---

## Task 0: Pre-flight verification

**Files:** read only.

- [ ] **Step 1: Confirm the schema plan has landed**

Run:

```powershell
Test-Path E:\repos\AALS\orchestrator\storage\migrator.js
Test-Path E:\repos\AALS\orchestrator\storage\migrations\0001_tenants.sql
Test-Path E:\repos\AALS\orchestrator\storage\migrations\0003_stripe_customers.sql
```

Expected: three lines, each `True`. If any is `False`, STOP. The storage-interface-schema plan must be
executed first.

- [ ] **Step 2: Confirm the column names match the seam table**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\migrations\0003_stripe_customers.sql -Pattern 'stripe_customer_id TEXT PRIMARY KEY'
Select-String -Path E:\repos\AALS\orchestrator\storage\migrations\0001_tenants.sql -Pattern 'tier\s+TEXT NOT NULL DEFAULT'
```

Expected: one match line from each command. If the customer column is named `customer_id` in the
migration, do NOT rename it here; update this plan's SQL constants to the actual name before Task 2 and
record the change in the Task 0 notes.

- [ ] **Step 3: Confirm no `priceId` readers and list `customerIdFor` callers**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\*.js,E:\repos\AALS\cli\*.js,E:\repos\AALS\scripts\*.js -Pattern 'priceId' -SimpleMatch
Select-String -Path E:\repos\AALS\orchestrator\*.js,E:\repos\AALS\cli\*.js -Pattern 'customerIdFor|tierOf|linkCustomer' 
```

Expected: the `priceId` search returns only lines inside `orchestrator/tenant-store.js`. The second search
returns `services.js` (customerIdFor) and `tenant-store.js`; `server.js` may call `linkCustomer` or
`tierOf` (note the line numbers for the server-wiring plan, do not edit them here).

- [ ] **Step 4: Record the baseline test state**

Run:

```powershell
npm test -- --silent 2>&1 | Select-Object -Last 8
```

Expected: a final line such as `Tests:       N passed, N total` with zero failed suites. Record N. If
anything fails before any change, STOP and report: this plan does not fix pre-existing failures.

- [ ] **Step 5: Create the feature branch**

Run:

```powershell
git -C E:\repos\AALS rev-parse --abbrev-ref HEAD
git -C E:\repos\AALS checkout -b feat/ras-s3-pg-tenant-store
```

Expected: first command prints the current branch (not `main`). Second prints
`Switched to a new branch 'feat/ras-s3-pg-tenant-store'`. If the first command prints `main`, the
checkout still creates the branch from main; that is correct.

---

## Task 1: Add the `pg` dependency

**Files:**
- Modify: `E:\repos\AALS\package.json`
- Modify: `E:\repos\AALS\package-lock.json` (npm-generated)

- [ ] **Step 1: Install pg 8.x**

Run:

```powershell
npm install pg@^8 --save
```

Expected: npm prints `added 1 package` (or more if transitive deps) and exits 0. No `ERESOLVE`.

- [ ] **Step 2: Verify the dependency is recorded**

Run:

```powershell
Select-String -Path E:\repos\AALS\package.json -Pattern '"pg": "\^8'
node -e "console.log(require('pg/package.json').version)"
```

Expected: first command prints one line containing `"pg": "^8.`; second prints a version string starting
with `8.`.

- [ ] **Step 3: Run the full test suite**

Run:

```powershell
npm test -- --silent 2>&1 | Select-Object -Last 4
```

Expected: same pass count as the Task 0 baseline. No new failures.

- [ ] **Step 4: Commit**

Run:

```powershell
git -C E:\repos\AALS add package.json package-lock.json
git -C E:\repos\AALS commit -m "chore(deps): add pg for Postgres tenant store" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

Expected: commit succeeds with `2 files changed` (or similar).

---

## Task 2: Unit tests for the Postgres tenant store (red)

**Files:**
- Create: `E:\repos\AALS\orchestrator\test\pg-tenant-store.test.js`

The fake pool implements only the six SQL statement shapes this module issues. It is a contract stub for
unit tests; the integration test in Task 5 proves the real SQL against Postgres.

- [ ] **Step 1: Write the failing test file**

Create `E:\repos\AALS\orchestrator\test\pg-tenant-store.test.js` with exactly this content:

```js
'use strict';

const { createPgTenantStore } = require('../storage/pg-tenant-store');
const { TenantScopeError } = require('../tenant-scope');
const { handleStripeEvent } = require('../stripe-webhook');

function createFakeDb() {
  const tenants = new Map();
  const customers = new Map();

  function ok(rows) {
    return { rows, rowCount: rows.length };
  }

  const pool = {
    async query(text, params = []) {
      if (text.startsWith('INSERT INTO tenants ')) {
        const [id] = params;
        if (!tenants.has(id)) tenants.set(id, { tenant_id: id, tier: 'trial', updated_at: 'T0' });
        return ok([]);
      }
      if (text.startsWith('INSERT INTO stripe_customers ')) {
        const [cust, tenant] = params;
        if (!tenants.has(tenant)) throw new Error('foreign key violation: tenants ' + tenant);
        const existing = customers.get(cust);
        if (existing === undefined) {
          customers.set(cust, tenant);
          return ok([{ tenant_id: tenant }]);
        }
        if (existing === tenant) return ok([{ tenant_id: tenant }]);
        return ok([]);
      }
      if (text.startsWith('SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id')) {
        const [cust] = params;
        return ok(customers.has(cust) ? [{ tenant_id: customers.get(cust) }] : []);
      }
      if (text.startsWith('UPDATE tenants SET tier')) {
        const [id, status] = params;
        const row = tenants.get(id);
        if (!row) return ok([]);
        row.tier = status;
        row.updated_at = 'T1';
        return ok([{ tenant_id: id, tier: status, updated_at: row.updated_at }]);
      }
      if (text.startsWith('SELECT tier, updated_at FROM tenants')) {
        const [id] = params;
        const row = tenants.get(id);
        return ok(row ? [{ tier: row.tier, updated_at: row.updated_at }] : []);
      }
      if (text.startsWith('SELECT stripe_customer_id FROM stripe_customers WHERE tenant_id')) {
        const [id] = params;
        const hit = [...customers.entries()].find(([, t]) => t === id);
        return ok(hit ? [{ stripe_customer_id: hit[0] }] : []);
      }
      throw new Error('fake db: unexpected SQL: ' + text);
    },
  };
  return { pool, tenants, customers };
}

describe('createPgTenantStore', () => {
  test('requires a pool with query()', () => {
    expect(() => createPgTenantStore()).toThrow(/pool/);
    expect(() => createPgTenantStore({})).toThrow(/pool/);
  });

  test('linkCustomer then resolveTenantByStripeCustomer returns the tenant context', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    const ctx = await store.resolveTenantByStripeCustomer('cus_a');
    expect(ctx.tenantId).toBe('tenant-a');
    expect(Object.isFrozen(ctx)).toBe(true);
  });

  test('a customer mapped to tenant A never resolves to tenant B', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await store.linkCustomer('cus_b', 'tenant-b');
    expect((await store.resolveTenantByStripeCustomer('cus_a')).tenantId).toBe('tenant-a');
    expect((await store.resolveTenantByStripeCustomer('cus_b')).tenantId).toBe('tenant-b');
    expect((await store.resolveTenantByStripeCustomer('cus_a')).tenantId).not.toBe('tenant-b');
  });

  test('an unmapped customer resolves to null (fail closed)', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    expect(await store.resolveTenantByStripeCustomer('cus_nobody')).toBeNull();
  });

  test('a missing or non-string customer id resolves to null without querying', async () => {
    const { pool } = createFakeDb();
    const spy = jest.spyOn(pool, 'query');
    const store = createPgTenantStore(pool);
    expect(await store.resolveTenantByStripeCustomer(undefined)).toBeNull();
    expect(await store.resolveTenantByStripeCustomer('')).toBeNull();
    expect(await store.resolveTenantByStripeCustomer({ id: 'cus_a' })).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  test('resolveTenant is the same function as resolveTenantByStripeCustomer', () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    expect(store.resolveTenant).toBe(store.resolveTenantByStripeCustomer);
  });

  test('re-linking the same customer to the same tenant is idempotent', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await expect(store.linkCustomer('cus_a', 'tenant-a')).resolves.toEqual({
      customerId: 'cus_a',
      tenantId: 'tenant-a',
    });
  });

  test('rebinding a customer to a different tenant is refused and the mapping is unchanged', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await expect(store.linkCustomer('cus_a', 'tenant-b')).rejects.toThrow(/already mapped/);
    expect((await store.resolveTenantByStripeCustomer('cus_a')).tenantId).toBe('tenant-a');
  });

  test('an invalid tenant slug is rejected before any write', async () => {
    const { pool, tenants, customers } = createFakeDb();
    const store = createPgTenantStore(pool);
    await expect(store.linkCustomer('cus_x', 'bad tenant!')).rejects.toBeInstanceOf(TenantScopeError);
    await expect(store.linkCustomer('cus_x', '../etc')).rejects.toBeInstanceOf(TenantScopeError);
    expect(tenants.size).toBe(0);
    expect(customers.size).toBe(0);
  });

  test('linkCustomer rejects an empty customer id', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await expect(store.linkCustomer('', 'tenant-a')).rejects.toThrow(/customerId is required/);
  });

  test('setTier writes the subscription status as the tenant tier and tierOf reads it back', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    const ctx = await store.resolveTenantByStripeCustomer('cus_a');
    const written = await store.setTier(ctx, { status: 'active', subscription: {} });
    expect(written.status).toBe('active');
    const read = await store.tierOf('tenant-a');
    expect(read.status).toBe('active');
  });

  test('setTier for a tenant that does not exist rejects (fail closed)', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    const { createTenantContext } = require('../tenant-scope');
    await expect(store.setTier(createTenantContext('ghost'), { status: 'active' })).rejects.toThrow(/no tenant/);
  });

  test('tierOf returns null for an unknown tenant', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    expect(await store.tierOf('nobody')).toBeNull();
  });

  test('customerIdFor returns the mapped customer or null', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    expect(await store.customerIdFor('tenant-a')).toBe('cus_a');
    expect(await store.customerIdFor('tenant-b')).toBeNull();
  });
});

describe('stripe webhook over the Postgres tenant store', () => {
  function topup(eventId, customer, cents) {
    return {
      id: eventId,
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_' + eventId,
          customer,
          amount_received: cents,
          metadata: { kind: 'topup' },
        },
      },
    };
  }

  test('a top-up from customer A credits tenant A only', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await store.linkCustomer('cus_b', 'tenant-b');
    const credits = [];
    const wallet = {
      creditWallet: (dir, ctx, opts) => credits.push({ tenant: ctx.tenantId, ...opts }),
    };
    const result = await handleStripeEvent(topup('evt_1', 'cus_a', 2500), {
      baseRunsDir: '/unused',
      resolveTenant: store.resolveTenant,
      wallet,
      setTier: store.setTier,
    });
    expect(result).toEqual({ action: 'credited', tenantId: 'tenant-a', amountUsd: 25 });
    expect(credits).toHaveLength(1);
    expect(credits[0].tenant).toBe('tenant-a');
    expect(credits.some(c => c.tenant === 'tenant-b')).toBe(false);
  });

  test('a top-up from an unmapped customer rejects (fail closed) and credits nobody', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    const wallet = { creditWallet: jest.fn() };
    await expect(
      handleStripeEvent(topup('evt_2', 'cus_stranger', 1000), {
        baseRunsDir: '/unused',
        resolveTenant: store.resolveTenant,
        wallet,
        setTier: store.setTier,
      })
    ).rejects.toThrow(/no tenant resolved/);
    expect(wallet.creditWallet).not.toHaveBeenCalled();
  });

  test('a subscription event for customer B updates tenant B tier and leaves tenant A untouched', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await store.linkCustomer('cus_b', 'tenant-b');
    const evt = {
      id: 'evt_sub',
      type: 'customer.subscription.updated',
      data: { object: { customer: 'cus_b', status: 'past_due', items: { data: [] } } },
    };
    const result = await handleStripeEvent(evt, {
      baseRunsDir: '/unused',
      resolveTenant: store.resolveTenant,
      wallet: { creditWallet: jest.fn() },
      setTier: store.setTier,
    });
    expect(result).toEqual({ action: 'tier_updated', tenantId: 'tenant-b', status: 'past_due' });
    expect((await store.tierOf('tenant-b')).status).toBe('past_due');
    expect((await store.tierOf('tenant-a')).status).toBe('trial');
  });
});
```

- [ ] **Step 2: Run the test to confirm it fails (red)**

Run:

```powershell
npx jest orchestrator/test/pg-tenant-store.test.js 2>&1 | Select-Object -Last 12
```

Expected: `Cannot find module '../storage/pg-tenant-store'` (suite fails to load). Red is correct here.

- [ ] **Step 3: Commit the red test**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/test/pg-tenant-store.test.js
git -C E:\repos\AALS commit -m "test(storage): failing unit tests for Postgres tenant store" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Implement the Postgres tenant store (green)

**Files:**
- Create: `E:\repos\AALS\orchestrator\storage\pg-tenant-store.js`

- [ ] **Step 1: Write the module**

Create `E:\repos\AALS\orchestrator\storage\pg-tenant-store.js` with exactly this content:

```js
'use strict';

// Postgres-backed tenant store (ADR-021 tenant isolation, ADR-022 billing).
// Replaces the flat-file orchestrator/tenant-store.js on the hosted path.
// Every method is async. resolveTenantByStripeCustomer is fail closed: an
// unmapped or malformed customer id resolves to null, never to another tenant.

const { createTenantContext } = require('../tenant-scope');

const SQL_INSERT_TENANT =
  'INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING';

// Re-linking the same customer to the same tenant is a no-op returning the row.
// Re-linking to a different tenant matches zero rows (the WHERE fails), so the
// caller sees an empty result and refuses. A customer can never move tenants.
const SQL_UPSERT_CUSTOMER =
  'INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ($1, $2) ' +
  'ON CONFLICT (stripe_customer_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id ' +
  'WHERE stripe_customers.tenant_id = EXCLUDED.tenant_id RETURNING tenant_id';

const SQL_TENANT_BY_CUSTOMER =
  'SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = $1';

const SQL_SET_TIER =
  'UPDATE tenants SET tier = $2, updated_at = now() WHERE tenant_id = $1 RETURNING tenant_id, tier, updated_at';

const SQL_TIER = 'SELECT tier, updated_at FROM tenants WHERE tenant_id = $1';

const SQL_CUSTOMER_FOR_TENANT =
  'SELECT stripe_customer_id FROM stripe_customers WHERE tenant_id = $1 ORDER BY created_at LIMIT 1';

function createPgTenantStore(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('pool with query() is required');
  }

  async function linkCustomer(customerId, tenantId) {
    if (typeof customerId !== 'string' || customerId.length === 0) {
      throw new Error('customerId is required');
    }
    createTenantContext(tenantId);
    await pool.query(SQL_INSERT_TENANT, [tenantId]);
    const { rows } = await pool.query(SQL_UPSERT_CUSTOMER, [customerId, tenantId]);
    if (rows.length === 0) {
      throw new Error('customer is already mapped to another tenant (refusing to rebind)');
    }
    return { customerId, tenantId };
  }

  async function resolveTenantByStripeCustomer(customerId) {
    if (typeof customerId !== 'string' || customerId.length === 0) return null;
    const { rows } = await pool.query(SQL_TENANT_BY_CUSTOMER, [customerId]);
    if (rows.length === 0) return null;
    return createTenantContext(rows[0].tenant_id);
  }

  async function setTier(tenantContext, { status } = {}) {
    if (!tenantContext || typeof tenantContext.tenantId !== 'string') {
      throw new Error('tenant context is required');
    }
    const { rows } = await pool.query(SQL_SET_TIER, [tenantContext.tenantId, status || null]);
    if (rows.length === 0) {
      throw new Error('no tenant row for tier update (fail closed): ' + tenantContext.tenantId);
    }
    return { status: rows[0].tier, updatedAt: rows[0].updated_at };
  }

  async function tierOf(tenantId) {
    const { rows } = await pool.query(SQL_TIER, [tenantId]);
    if (rows.length === 0) return null;
    return { status: rows[0].tier, updatedAt: rows[0].updated_at };
  }

  async function customerIdFor(tenantId) {
    const { rows } = await pool.query(SQL_CUSTOMER_FOR_TENANT, [tenantId]);
    return rows.length === 0 ? null : rows[0].stripe_customer_id;
  }

  return {
    linkCustomer,
    resolveTenantByStripeCustomer,
    resolveTenant: resolveTenantByStripeCustomer,
    setTier,
    tierOf,
    customerIdFor,
  };
}

module.exports = { createPgTenantStore };
```

Note on the status null coercion: `setTier` with no status writes NULL into `tenants.tier`. The
`tier` column is `NOT NULL`, so this would fail at the database. Task 3 Step 2 adds a guard for that.

- [ ] **Step 2: Reject a missing status before the write**

Edit `pg-tenant-store.js`: replace the `setTier` body's first statement group so a missing status throws
before any query. Replace:

```js
    const { rows } = await pool.query(SQL_SET_TIER, [tenantContext.tenantId, status || null]);
```

with:

```js
    if (typeof status !== 'string' || status.length === 0) {
      throw new Error('subscription status is required to set tier');
    }
    const { rows } = await pool.query(SQL_SET_TIER, [tenantContext.tenantId, status]);
```

Also in `setTier`, the destructured parameter `{ status } = {}` stays as written.

- [ ] **Step 3: Run the unit tests (green)**

Run:

```powershell
npx jest orchestrator/test/pg-tenant-store.test.js 2>&1 | Select-Object -Last 25
```

Expected: `Tests:       17 passed, 17 total` (the count of `test(` blocks in the file; if the count
differs, the file is missing or duplicating tests, not the module). No failures.

- [ ] **Step 4: Confirm the module is ASCII only**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-tenant-store.js -Pattern '[^\x00-\x7F]'
```

Expected: no output.

- [ ] **Step 5: Commit**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/storage/pg-tenant-store.js
git -C E:\repos\AALS commit -m "feat(storage): Postgres tenant store with fail-closed Stripe customer mapping" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Make the webhook core async (red, then green)

**Files:**
- Modify: `E:\repos\AALS\orchestrator\test\stripe-webhook.test.js`
- Modify: `E:\repos\AALS\orchestrator\stripe-webhook.js`

The existing tests call `handleStripeEvent` synchronously. After this task every call is awaited and every
fail-closed assertion uses `rejects`.

- [ ] **Step 1: Update the existing tests to the async contract (red)**

In `E:\repos\AALS\orchestrator\test\stripe-webhook.test.js`, make these exact changes:

1. Every `test('...', () => {` whose body calls `handleStripeEvent` becomes `test('...', async () => {`.
   Affected tests (by their names in the file): the topup-credits test, the amount-fallback test, the
   idempotent replay test, the two-events-sum test, the run_hold ignored test, the subscription setTier
   test, the unknown-type test, and the two missing-id/missing-type tests.
2. Every bare call `handleStripeEvent(` used as a statement or assignment gets `await` in front:
   `const result = await handleStripeEvent(`, `await handleStripeEvent(evt, deps);`.
3. Replace each sync throw assertion with a rejection assertion. Exact pattern:

Replace:

```js
    expect(() => handleStripeEvent(evt, deps)).toThrow();
```

with:

```js
    await expect(handleStripeEvent(evt, deps)).rejects.toThrow();
```

Replace (missing-id case):

```js
    expect(() =>
      handleStripeEvent({ type: 'payment_intent.succeeded', data: { object: {} } }, deps)
    ).toThrow();
```

with:

```js
    await expect(
      handleStripeEvent({ type: 'payment_intent.succeeded', data: { object: {} } }, deps)
    ).rejects.toThrow();
```

Replace (subscription no-tenant case, currently an `expect(() => ...)` wrapping a multi-line
`handleStripeEvent(` call followed by `).toThrow();`) with the same shape:
`await expect(handleStripeEvent(` ... `)).rejects.toThrow();`.

Replace (missing-type one-liner):

```js
    expect(() => handleStripeEvent({ id: 'evt_noid', data: { object: {} } }, deps)).toThrow();
```

with:

```js
    await expect(handleStripeEvent({ id: 'evt_noid', data: { object: {} } }, deps)).rejects.toThrow();
```

Note: the test named "missing event.id throws" currently uses the object literal `{ type: ..., data: ... }`
without an `id`; keep that literal exactly as it is.

- [ ] **Step 2: Run the webhook core tests to confirm red**

Run:

```powershell
npx jest orchestrator/test/stripe-webhook.test.js 2>&1 | Select-Object -Last 20
```

Expected: failures on tests that now expect the Promise-based contract (for example, `result.action`
read from a Promise is `undefined`, or `rejects` on a synchronous value). Red is expected here, since
`handleStripeEvent` is still synchronous; the awaited calls still return plain objects, so the first
failures appear only on the rejection assertions. If the whole suite passes unchanged, STOP: the test
edits were not applied.

- [ ] **Step 3: Replace `handleStripeEvent` with the async version**

In `E:\repos\AALS\orchestrator\stripe-webhook.js`, keep the header comment block (lines 1-9) unchanged,
and replace everything from `function handleStripeEvent(event, deps = {}) {` to the end of the file with
exactly this:

```js
async function handleStripeEvent(event, deps = {}) {
  if (!event || typeof event.id !== 'string' || event.id.length === 0) {
    throw new Error('stripe event is missing a string id');
  }
  if (typeof event.type !== 'string' || event.type.length === 0) {
    throw new Error('stripe event is missing a string type');
  }

  const { baseRunsDir, resolveTenant, wallet, setTier } = deps;
  const object = (event.data && event.data.object) || {};

  if (event.type === 'payment_intent.succeeded') {
    const pi = object;
    const kind = pi.metadata && pi.metadata.kind;
    if (kind !== 'topup') {
      return { action: 'ignored', reason: 'non-topup payment_intent' };
    }

    const customerId = pi.customer;
    const tenant = await resolveTenant(customerId);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for topup payment_intent customer (fail closed): ' +
          JSON.stringify(customerId)
      );
    }

    // Stripe guarantees one of amount_received / amount on a succeeded intent.
    // If both were somehow absent, amountUsd is NaN and creditWallet rejects it
    // (fail closed) -- a malformed event never produces a silent bad credit.
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    const amountUsd = cents / 100;

    await wallet.creditWallet(baseRunsDir, tenant, {
      amountUsd,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountUsd };
  }

  if (event.type.indexOf('customer.subscription.') === 0) {
    const sub = object;
    const tenant = await resolveTenant(sub.customer);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for subscription event customer (fail closed): ' +
          JSON.stringify(sub.customer)
      );
    }

    await setTier(tenant, { status: sub.status, subscription: sub });

    return { action: 'tier_updated', tenantId: tenant.tenantId, status: sub.status };
  }

  return { action: 'ignored', reason: 'unhandled type', type: event.type };
}

module.exports = { handleStripeEvent };
```

Note: the `--` inside the existing comment is ASCII (two hyphens), which is the house substitute for
em-dash. Keep it.

- [ ] **Step 4: Run the webhook core tests (green)**

Run:

```powershell
npx jest orchestrator/test/stripe-webhook.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests:` line with zero failed; pass count equal to the original file's test count.

- [ ] **Step 5: Commit**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/stripe-webhook.js orchestrator/test/stripe-webhook.test.js
git -C E:\repos\AALS commit -m "refactor(webhook): make handleStripeEvent async for Postgres tenant store" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Make the HTTP edge await the core and cover async failures

**Files:**
- Modify: `E:\repos\AALS\orchestrator\test\stripe-webhook-endpoint.test.js`
- Modify: `E:\repos\AALS\orchestrator\stripe-webhook-endpoint.js`

- [ ] **Step 1: Add failing tests for async failures (red)**

Append to `E:\repos\AALS\orchestrator\test\stripe-webhook-endpoint.test.js` (reuse the file's existing
`adapterReturning` and `topupEvent` helpers and its `wallet` fixture style; if the helper names differ in
the file, use the names the file already defines):

```js
test('a database error while resolving the tenant returns 500 and credits nothing', async () => {
  const wallet = { creditWallet: jest.fn() };
  const handler = createStripeWebhookHandler({
    adapter: adapterReturning(topupEvent),
    baseRunsDir: '/unused',
    resolveTenant: async () => {
      throw new Error('connection reset');
    },
    wallet,
    setTier: jest.fn(),
  });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
  expect(res.body.error).toBe('processing failed');
  expect(wallet.creditWallet).not.toHaveBeenCalled();
});

test('a rejected setTier on a subscription event returns 500 (Stripe retries)', async () => {
  const subEvent = {
    id: 'evt_sub_fail',
    type: 'customer.subscription.updated',
    data: { object: { customer: 'cus_acme', status: 'active', items: { data: [] } } },
  };
  const handler = createStripeWebhookHandler({
    adapter: adapterReturning(subEvent),
    baseRunsDir: '/unused',
    resolveTenant: async () => ({ tenantId: 'acme' }),
    wallet: { creditWallet: jest.fn() },
    setTier: async () => {
      throw new Error('no tenant row for tier update');
    },
  });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
});
```

- [ ] **Step 2: Run to confirm red**

Run:

```powershell
npx jest orchestrator/test/stripe-webhook-endpoint.test.js 2>&1 | Select-Object -Last 15
```

Expected: the two new tests fail. With the current synchronous `handleStripeEvent` call in the endpoint,
the rejected Promise is not caught by the try/catch, so the handler rejects (`Error: connection reset`)
instead of returning 500. If the new tests already pass, STOP and inspect: the Task 4 change must be in
place first.

- [ ] **Step 3: Await the core inside the try block**

In `E:\repos\AALS\orchestrator\stripe-webhook-endpoint.js`, replace exactly this line:

```js
      const result = handleStripeEvent(event, { baseRunsDir, resolveTenant, wallet, setTier });
```

with:

```js
      const result = await handleStripeEvent(event, { baseRunsDir, resolveTenant, wallet, setTier });
```

The `await` must stay inside the `try`, so rejections reach the existing `catch` and return 500. Do not
move it outside.

- [ ] **Step 4: Run the endpoint tests (green)**

Run:

```powershell
npx jest orchestrator/test/stripe-webhook-endpoint.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests:` with zero failed, including the two new tests.

- [ ] **Step 5: Run the webhook suites together**

Run:

```powershell
npx jest orchestrator/test/stripe-webhook 2>&1 | Select-Object -Last 6
```

Expected: zero failed across `stripe-webhook.test.js` and `stripe-webhook-endpoint.test.js`.

- [ ] **Step 6: Commit**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/stripe-webhook-endpoint.js orchestrator/test/stripe-webhook-endpoint.test.js
git -C E:\repos\AALS commit -m "fix(webhook): return 500 when async tenant or tier writes reject" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Make createTopUp await the mapped customer (Promise-leak guard)

**Files:**
- Modify: `E:\repos\AALS\orchestrator\test\services.test.js`
- Modify: `E:\repos\AALS\orchestrator\services.js`

Without this change, `createTopUp` would pass a Promise from `customerIdFor` to Stripe as `customerId`
(a truthy value, so the `!customerId` guard does not catch it).

- [ ] **Step 1: Add the regression test (red)**

Append to `E:\repos\AALS\orchestrator\test\services.test.js` a test that uses the file's existing
services-construction helper (the one the other `createTopUp` tests use; read the file's top 40 lines to
copy its fixture style). The test must:

1. Build the services object with a `tenantStore` whose `customerIdFor` is
   `async () => 'cus_async'` and a `stripeAdapter` whose `createTopUp` is `jest.fn(async () => ({ id: 'pi_1' }))`.
2. Call `await services.createTopUp({ tenantId: 'acme' }, { amountUsd: 10 })`.
3. Assert `stripeAdapter.createTopUp` was called with `expect.objectContaining({ customerId: 'cus_async' })`.
4. Assert `typeof` the `customerId` argument is `'string'`.

Run:

```powershell
npx jest orchestrator/test/services.test.js -t "async customer" 2>&1 | Select-Object -Last 12
```

Expected: fails with the customerId being a Promise (`expect.objectContaining` mismatch). Red is correct.

- [ ] **Step 2: Make createTopUp async and await customerIdFor**

In `E:\repos\AALS\orchestrator\services.js`, change the function header from
`  function createTopUp(tenantContext, { amountUsd } = {}) {` to
`  async function createTopUp(tenantContext, { amountUsd } = {}) {`, and replace:

```js
    const customerId = tenantStore.customerIdFor
      ? tenantStore.customerIdFor(tenantContext.tenantId)
      : null;
```

with:

```js
    const customerId = tenantStore.customerIdFor
      ? await tenantStore.customerIdFor(tenantContext.tenantId)
      : null;
```

Then change the return to `return await stripeAdapter.createTopUp({` ... `});` (the object literal
stays the same). The `await` on the return makes adapter rejections propagate to the caller as
rejections, which is the same contract as before for a sync throw.

- [ ] **Step 3: Update the existing createTopUp tests to await**

In `services.test.js`, every existing call `services.createTopUp(` or `createTopUp(` that asserts on the
result or on a thrown error must become `await`, and every `expect(() => ...createTopUp(...)).toThrow(`
becomes `await expect(...createTopUp(...)).rejects.toThrow(`. Make the enclosing test `async`.

- [ ] **Step 4: Run the services suite (green)**

Run:

```powershell
npx jest orchestrator/test/services.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests:` with zero failed, including the regression test.

- [ ] **Step 5: Flag the server caller (do not edit server.js here)**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\server.js -Pattern 'createTopUp'
```

Expected: one or more lines. Record them in the commit body as "server.js call sites need await; owned by
server-wiring plan". Do NOT edit `server.js` in this leaf.

- [ ] **Step 6: Commit**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/services.js orchestrator/test/services.test.js
git -C E:\repos\AALS commit -m "fix(services): await mapped Stripe customer in createTopUp" -m "server.js call sites need await; owned by the server-wiring plan." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Integration test against real Postgres (gated)

**Files:**
- Create: `E:\repos\AALS\orchestrator\test\pg-tenant-store.integration.test.js`

This test proves the real SQL (the `ON CONFLICT ... WHERE` rebind refusal and the FK) against Postgres.
It drops and recreates the `public` schema, so it must only run against a disposable database.

- [ ] **Step 1: Write the gated test**

Create `E:\repos\AALS\orchestrator\test\pg-tenant-store.integration.test.js` with exactly this content:

```js
'use strict';

const path = require('path');
const { Pool } = require('pg');
const { runMigrations } = require('../storage/migrator');
const { createPgTenantStore } = require('../storage/pg-tenant-store');

const MIGRATIONS = path.join(__dirname, '..', 'storage', 'migrations');
const url = process.env.DATABASE_URL_TEST;
const describeDb = url ? describe : describe.skip;

describeDb('pg tenant store against real Postgres', () => {
  let pool;
  let store;

  beforeAll(async () => {
    if (process.env.DATABASE_URL && process.env.DATABASE_URL === url) {
      throw new Error('DATABASE_URL_TEST must differ from DATABASE_URL (this suite drops the schema)');
    }
    pool = new Pool({ connectionString: url, max: 2 });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(pool, MIGRATIONS, { log: () => {} });
    store = createPgTenantStore(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  test('customer A resolves to tenant A and never to tenant B', async () => {
    await store.linkCustomer('cus_int_a', 'int-tenant-a');
    await store.linkCustomer('cus_int_b', 'int-tenant-b');
    expect((await store.resolveTenantByStripeCustomer('cus_int_a')).tenantId).toBe('int-tenant-a');
    expect((await store.resolveTenantByStripeCustomer('cus_int_b')).tenantId).toBe('int-tenant-b');
  });

  test('the database refuses to rebind a customer to another tenant', async () => {
    await expect(store.linkCustomer('cus_int_a', 'int-tenant-b')).rejects.toThrow(/already mapped/);
    expect((await store.resolveTenantByStripeCustomer('cus_int_a')).tenantId).toBe('int-tenant-a');
  });

  test('unmapped customer resolves to null against the real table', async () => {
    expect(await store.resolveTenantByStripeCustomer('cus_int_nobody')).toBeNull();
  });

  test('the FK rejects a direct orphan customer row', async () => {
    await expect(
      pool.query(
        "INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_orphan', 'ghost-tenant')"
      )
    ).rejects.toThrow(/foreign key/);
  });

  test('setTier then tierOf round-trips through the real tenants row', async () => {
    const ctx = await store.resolveTenantByStripeCustomer('cus_int_a');
    await store.setTier(ctx, { status: 'active' });
    expect((await store.tierOf('int-tenant-a')).status).toBe('active');
    expect((await store.tierOf('int-tenant-b')).status).toBe('trial');
  });
});
```

- [ ] **Step 2: Run without the variable (skipped)**

Run:

```powershell
npx jest orchestrator/test/pg-tenant-store.integration.test.js 2>&1 | Select-Object -Last 6
```

Expected: `Tests:       5 skipped, 5 total` and exit 0.

- [ ] **Step 3: Run against a disposable Postgres (green)**

Start a disposable local Postgres (Docker, which is the same image family as Neon's engine) and point the
variable at it. Run:

```powershell
docker run -d --name ras-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16
$env:DATABASE_URL_TEST = 'postgres://postgres:test@localhost:55432/postgres'
Start-Sleep -Seconds 5
npx jest orchestrator/test/pg-tenant-store.integration.test.js 2>&1 | Select-Object -Last 10
```

Expected: `Tests:       5 passed, 5 total`. If the connection is refused, the container is not ready;
wait and re-run. If the suite errors with `relation "tenants" does not exist`, the migrator did not run:
STOP and report. Do not treat a container start line alone as a pass; the Jest summary must show 5 passed.

Clean up:

```powershell
Remove-Item Env:DATABASE_URL_TEST
docker rm -f ras-pg-test
```

- [ ] **Step 4: Commit**

Run:

```powershell
git -C E:\repos\AALS add orchestrator/test/pg-tenant-store.integration.test.js
git -C E:\repos\AALS commit -m "test(storage): integration tests for Postgres tenant store (gated)" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Full verification

**Files:** none modified.

- [ ] **Step 1: Full Jest suite**

Run:

```powershell
npm test 2>&1 | Select-Object -Last 8
```

Expected: `Tests:` line with zero failed. The pass count equals the Task 0 baseline plus the new unit tests
(17 from `pg-tenant-store.test.js`, 2 from `stripe-webhook-endpoint.test.js`, 1 from `services.test.js`)
and the integration suite shows as skipped unless `DATABASE_URL_TEST` is set.

- [ ] **Step 2: Confirm no stray synchronous callers of the changed functions**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\*.js -Pattern 'handleStripeEvent\(' 
```

Expected: matches only in `stripe-webhook.js` (definition and export), `stripe-webhook-endpoint.js`
(the awaited call), and tests. Any other file in the output must already `await` the call; otherwise fix
it in this task and commit.

- [ ] **Step 3: Confirm ASCII only in every touched file**

Run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-tenant-store.js,E:\repos\AALS\orchestrator\stripe-webhook.js,E:\repos\AALS\orchestrator\stripe-webhook-endpoint.js,E:\repos\AALS\orchestrator\services.js,E:\repos\AALS\orchestrator\test\pg-tenant-store.test.js,E:\repos\AALS\orchestrator\test\pg-tenant-store.integration.test.js -Pattern '[^\x00-\x7F]'
```

Expected: no output.

- [ ] **Step 4: Confirm the files touched match the plan**

Run:

```powershell
git -C E:\repos\AALS diff --name-only main...HEAD
```

Expected exactly these paths (order may vary):
`package.json`, `package-lock.json`, `orchestrator/storage/pg-tenant-store.js`,
`orchestrator/test/pg-tenant-store.test.js`, `orchestrator/test/pg-tenant-store.integration.test.js`,
`orchestrator/stripe-webhook.js`, `orchestrator/stripe-webhook-endpoint.js`,
`orchestrator/test/stripe-webhook.test.js`, `orchestrator/test/stripe-webhook-endpoint.test.js`,
`orchestrator/services.js`, `orchestrator/test/services.test.js`.
Any extra path is a scope violation: revert it. `orchestrator/server.js` and `orchestrator/tenant-store.js`
must NOT appear.

---

## Acceptance criteria

1. `createPgTenantStore(pool)` exposes `linkCustomer`, `resolveTenantByStripeCustomer`, `resolveTenant`
   (same function), `setTier`, `tierOf`, `customerIdFor`; every method returns a Promise.
2. A customer mapped to tenant A never resolves to tenant B, proven in the unit suite (fake pool) and in
   the integration suite (real FK and upsert).
3. An unmapped, empty, or non-string customer resolves to `null` and issues no query.
4. Re-binding a customer to a different tenant is refused and the original mapping is unchanged.
5. `handleStripeEvent` is async and awaits every tenant-store and wallet call; fail-closed conditions
   reject.
6. The HTTP handler returns 500 (never an unhandled rejection) when a tenant or tier write rejects.
7. `createTopUp` awaits `customerIdFor`; a regression test proves a Promise is never sent to Stripe.
8. `pg` is a runtime dependency in `package.json`.
9. `npm test` is green; the integration suite passes against a disposable Postgres 16 when
   `DATABASE_URL_TEST` is set.

## Rollback

Each task is its own commit. To revert the storage path only, revert Task 3 and Task 7 commits; the
flat-file path (`orchestrator/tenant-store.js`) is untouched and keeps working because this leaf never
removes it. Reverting Tasks 4-6 restores the synchronous contract, which is only safe while the server
still uses the flat-file store.

## Handoff notes for downstream plans

- server-wiring plan: construct `createPgTenantStore(pool)` at the composition root and pass
  `resolveTenant` and `setTier` into `createStripeWebhookHandler`; `await` every `createTopUp` call site
  (listed by the Task 6 Step 5 grep); replace `tenantStore.linkCustomer` and `tierOf` call sites with the
  awaited Postgres versions.
- pg-pool-wallet-ledger plan: the wallet adapter passed into `createStripeWebhookHandler` must expose
  `creditWallet(baseRunsDir, tenantContext, { amountUsd, stripeRef, idemKey })` with the positional
  signature used here, or the composition root must adapt it.
- server-consolidation plan: delete `orchestrator/tenant-store.js` once no caller imports it.
