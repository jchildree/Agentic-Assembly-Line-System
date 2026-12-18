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
          currency: 'usd',
          metadata: { kind: 'topup', tenant_id: customer === 'cus_b' ? 'tenant-b' : 'tenant-a' },
        },
      },
    };
  }

  const asStore = (pgTenantStore, ledger) => ({
    ledger,
    tenants: {
      resolveTenantByStripeCustomer: pgTenantStore.resolveTenantByStripeCustomer,
      setTier: pgTenantStore.setTier,
    },
  });

  test('a top-up from customer A credits tenant A only', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    await store.linkCustomer('cus_b', 'tenant-b');
    const credits = [];
    const ledger = {
      creditWallet: async (ctx, opts) => { credits.push({ tenant: ctx.tenantId, ...opts }); return { balanceMicros: opts.amountMicros }; },
    };
    const result = await handleStripeEvent(topup('evt_1', 'cus_a', 2500), { store: asStore(store, ledger) });
    expect(result).toEqual({ action: 'credited', tenantId: 'tenant-a', amountMicros: 25000000 });
    expect(credits).toHaveLength(1);
    expect(credits[0].tenant).toBe('tenant-a');
    expect(credits.some(c => c.tenant === 'tenant-b')).toBe(false);
  });

  test('a top-up from an unmapped customer rejects (fail closed) and credits nobody', async () => {
    const { pool } = createFakeDb();
    const store = createPgTenantStore(pool);
    await store.linkCustomer('cus_a', 'tenant-a');
    const ledger = { creditWallet: jest.fn() };
    await expect(
      handleStripeEvent(topup('evt_2', 'cus_stranger', 1000), { store: asStore(store, ledger) })
    ).rejects.toThrow(/no tenant resolved/);
    expect(ledger.creditWallet).not.toHaveBeenCalled();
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
    const result = await handleStripeEvent(evt, { store: asStore(store, { creditWallet: jest.fn() }) });
    expect(result).toEqual({ action: 'tier_updated', tenantId: 'tenant-b', status: 'past_due' });
    expect((await store.tierOf('tenant-b')).status).toBe('past_due');
    expect((await store.tierOf('tenant-a')).status).toBe('trial');
  });
});
