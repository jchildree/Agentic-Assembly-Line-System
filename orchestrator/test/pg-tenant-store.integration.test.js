'use strict';

const { createPgTenantStore } = require('../storage/pg-tenant-store');
const { testPool, resetDb } = require('./helpers/pg-test-support');

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDb('pg tenant store against real Postgres', () => {
  let pool;
  let store;

  beforeAll(async () => {
    pool = testPool(2);
    await resetDb(pool);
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
      pool.query("INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_orphan', 'ghost-tenant')")
    ).rejects.toThrow(/foreign key/);
  });

  test('setTier then tierOf round-trips through the real tenants row', async () => {
    const ctx = await store.resolveTenantByStripeCustomer('cus_int_a');
    await store.setTier(ctx, { status: 'active' });
    expect((await store.tierOf('int-tenant-a')).status).toBe('active');
    expect((await store.tierOf('int-tenant-b')).status).toBe('trial');
  });

  test('customerIdFor returns the mapped customer', async () => {
    expect(await store.customerIdFor('int-tenant-a')).toBe('cus_int_a');
    expect(await store.customerIdFor('nobody')).toBeNull();
  });
});
