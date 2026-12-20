'use strict';

const crypto = require('crypto');
const { makeFlatFileAdapter, FLAT_CAPS, MICRO } = require('./adapters');
const { runContractSuite } = require('./contract');

describe('storage contract [flat-file]', () => {
  runContractSuite(makeFlatFileAdapter, FLAT_CAPS);
});

describe('flat-file documented gaps (current behaviour, asserted on purpose)', () => {
  test('GAP: debit is not balance-enforced, so balance can go negative', async () => {
    const a = makeFlatFileAdapter();
    try {
      const ctx = await a.newTenant('gp' + crypto.randomBytes(2).toString('hex'));
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 1 * MICRO });
      expect(await a.debit(ctx, { idemKey: 'gap-1', priceMicros: 2 * MICRO, runId: 'r' })).toBe(-1 * MICRO);
    } finally {
      await a.close();
    }
  });

  test('GAP: relinking a Stripe customer silently moves it between tenants', async () => {
    const a = makeFlatFileAdapter();
    try {
      const T1 = await a.newTenant('gq');
      const T2 = await a.newTenant('gr');
      await a.tenantStore.linkCustomer('cus_gap', T1.tenantId);
      await a.tenantStore.linkCustomer('cus_gap', T2.tenantId);
      expect((await a.tenantStore.resolveTenant('cus_gap')).tenantId).toBe(T2.tenantId);
    } finally {
      await a.close();
    }
  });
});
