'use strict';

const crypto = require('crypto');
const { InsufficientBalance } = require('../../storage/pg-wallet');
const { MICRO } = require('./adapters');

const hex = () => crypto.randomBytes(4).toString('hex');

function runContractSuite(makeAdapter, caps) {
  let a;
  beforeEach(() => {
    a = makeAdapter();
  });
  afterEach(async () => {
    await a.close();
  });

  test('credit is idempotent on idemKey: one row, counted once', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'evt_1', amountMicros: 10 * MICRO, stripeRef: 'pi_1' });
    const replay = await a.credit(ctx, { idemKey: 'evt_1', amountMicros: 10 * MICRO, stripeRef: 'pi_1' });
    expect(replay).toBe(10 * MICRO);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'credit')).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(10 * MICRO);
  });

  test('credit rejects a non-positive amount and leaves balance at zero', async () => {
    const ctx = await a.newTenant('ct');
    await expect(a.credit(ctx, { idemKey: 'evt_0', amountMicros: 0 })).rejects.toThrow();
    expect(await a.balance(ctx)).toBe(0);
  });

  test('debit reduces balance by the priced amount', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const bal = await a.debit(ctx, { idemKey: 'run-1:build:0', priceMicros: 1500000, runId: 'run-1' });
    expect(bal).toBe(8500000);
    expect(await a.balance(ctx)).toBe(8500000);
  });

  test('debit replay with the same idemKey charges once', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    await a.debit(ctx, { idemKey: 'run-1:build:0', priceMicros: 1 * MICRO, runId: 'run-1' });
    const replay = await a.debit(ctx, { idemKey: 'run-1:build:0', priceMicros: 1 * MICRO, runId: 'run-1' });
    expect(replay).toBe(9 * MICRO);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(1);
  });

  test('debit without idemKey is rejected and writes no row', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 5 * MICRO });
    const err = await a.debit(ctx, { priceMicros: 1 * MICRO, runId: 'r' }).catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).toMatch(/idemKey/);
    expect(await a.balance(ctx)).toBe(5 * MICRO);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(0);
  });

  if (caps.debitBalanceEnforced) {
    test('debit beyond balance throws InsufficientBalance and leaves balance unchanged', async () => {
      const ctx = await a.newTenant('ct');
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 1 * MICRO });
      await expect(
        a.debit(ctx, { idemKey: 'd-1', priceMicros: 2 * MICRO, runId: 'r' })
      ).rejects.toBeInstanceOf(InsufficientBalance);
      expect(await a.balance(ctx)).toBe(1 * MICRO);
      expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(0);
    });
  }

  if (caps.insufficientBalanceError) {
    test('InsufficientBalance carries a stable name and code', async () => {
      const ctx = await a.newTenant('ct');
      const err = await a.debit(ctx, { idemKey: 'd-2', priceMicros: 1 * MICRO, runId: 'r' }).catch(e => e);
      expect(err).toBeInstanceOf(InsufficientBalance);
      expect(err.name).toBe('InsufficientBalance');
      expect(err.code).toBe('INSUFFICIENT_BALANCE');
    });
  }

  test('wallet balances and ledger rows are isolated per tenant', async () => {
    const A = await a.newTenant('ta');
    const B = await a.newTenant('tb');
    await a.credit(A, { idemKey: 'evt_a', amountMicros: 10 * MICRO });
    expect(await a.balance(B)).toBe(0);
    expect(await a.ledgerRows(B)).toEqual([]);
  });

  test('the same idemKey in two tenants credits each tenant once', async () => {
    const A = await a.newTenant('ta');
    const B = await a.newTenant('tb');
    await a.credit(A, { idemKey: 'evt_shared', amountMicros: 10 * MICRO });
    await a.credit(B, { idemKey: 'evt_shared', amountMicros: 3 * MICRO });
    expect(await a.balance(A)).toBe(10 * MICRO);
    expect(await a.balance(B)).toBe(3 * MICRO);
  });

  if (caps.runStore) {
    test('a run stored for tenant A is invisible to tenant B', async () => {
      const A = await a.newTenant('ra');
      const B = await a.newTenant('rb');
      const runId = 'run-' + hex();
      await a.runStore.put(A, { runId, state: 'RUNNING', snapshot: {} });
      expect(await a.runStore.get(A, runId)).toMatchObject({ runId, state: 'RUNNING' });
      expect(await a.runStore.get(B, runId)).toBeNull();
      expect(await a.runStore.list(B)).toEqual([]);
      expect((await a.runStore.list(A)).map(r => r.runId)).toContain(runId);
    });
  }

  if (caps.stripeResolution) {
    test('a linked Stripe customer resolves to its tenant', async () => {
      const T = await a.newTenant('ts');
      const cus = 'cus_' + hex();
      await a.tenantStore.linkCustomer(cus, T.tenantId);
      const resolved = await a.tenantStore.resolveTenant(cus);
      expect(resolved).not.toBeNull();
      expect(resolved.tenantId).toBe(T.tenantId);
    });

    test('an unknown Stripe customer resolves to null (fail closed)', async () => {
      expect(await a.tenantStore.resolveTenant('cus_unknown_' + hex())).toBeNull();
    });

    if (caps.relinkMovesCustomer) {
      test('relinking a Stripe customer moves resolution to the new tenant', async () => {
        const T1 = await a.newTenant('t1');
        const T2 = await a.newTenant('t2');
        const cus = 'cus_' + hex();
        await a.tenantStore.linkCustomer(cus, T1.tenantId);
        await a.tenantStore.linkCustomer(cus, T2.tenantId);
        expect((await a.tenantStore.resolveTenant(cus)).tenantId).toBe(T2.tenantId);
      });
    } else {
      test('relinking a Stripe customer to another tenant is refused and resolution is unchanged', async () => {
        const T1 = await a.newTenant('t1');
        const T2 = await a.newTenant('t2');
        const cus = 'cus_' + hex();
        await a.tenantStore.linkCustomer(cus, T1.tenantId);
        await expect(a.tenantStore.linkCustomer(cus, T2.tenantId)).rejects.toThrow(/another tenant/);
        expect((await a.tenantStore.resolveTenant(cus)).tenantId).toBe(T1.tenantId);
      });
    }
  }
}

module.exports = { runContractSuite };
