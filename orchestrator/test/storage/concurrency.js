'use strict';

const { InsufficientBalance } = require('../../storage/pg-wallet');
const { MICRO } = require('./adapters');

function runConcurrencySuite(makeAdapter) {
  let a;
  beforeEach(() => {
    a = makeAdapter();
  });
  afterEach(async () => {
    await a.close();
  });

  test('20 concurrent credits with one idemKey: exactly one ledger row, balance equals one credit', async () => {
    const ctx = await a.newTenant('kc');
    const calls = Array.from({ length: 20 }, () =>
      a.credit(ctx, { idemKey: 'evt_same', amountMicros: 10 * MICRO, stripeRef: 'pi_same' })
    );
    const settled = await Promise.allSettled(calls);
    expect(settled.filter(s => s.status === 'rejected')).toEqual([]);
    const rows = (await a.ledgerRows(ctx)).filter(r => r.kind === 'credit' && r.idemKey === 'evt_same');
    expect(rows).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(10 * MICRO);
  });

  test('15 concurrent debits of 1.00 against balance 10.00: exactly 10 succeed, never negative', async () => {
    const ctx = await a.newTenant('kd');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const calls = Array.from({ length: 15 }, (_, i) =>
      a.debit(ctx, { idemKey: 'd-' + i, priceMicros: 1 * MICRO, runId: 'r-' + i })
    );
    const settled = await Promise.allSettled(calls);
    const ok = settled.filter(s => s.status === 'fulfilled');
    const failed = settled.filter(s => s.status === 'rejected');
    expect(ok).toHaveLength(10);
    expect(failed).toHaveLength(5);
    for (const f of failed) {
      expect(f.reason).toBeInstanceOf(InsufficientBalance);
    }
    expect(ok.every(s => s.value >= 0)).toBe(true);
    expect(await a.balance(ctx)).toBe(0);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(10);
  });

  test('20 concurrent debits with one idemKey: one debit row, balance reduced once', async () => {
    const ctx = await a.newTenant('kr');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const calls = Array.from({ length: 20 }, () =>
      a.debit(ctx, { idemKey: 'd-same', priceMicros: 1 * MICRO, runId: 'r-same' })
    );
    const settled = await Promise.allSettled(calls);
    expect(settled.filter(s => s.status === 'rejected')).toEqual([]);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(9 * MICRO);
  });

  test('concurrent credit and debit on two tenants do not interfere', async () => {
    const A = await a.newTenant('xa');
    const B = await a.newTenant('xb');
    await a.credit(A, { idemKey: 'seed', amountMicros: 5 * MICRO });
    await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => a.debit(A, { idemKey: 'a-' + i, priceMicros: 1 * MICRO, runId: 'ra' })),
      ...Array.from({ length: 5 }, (_, i) => a.credit(B, { idemKey: 'b-' + i, amountMicros: 1 * MICRO })),
    ]);
    expect(await a.balance(A)).toBe(0);
    expect(await a.balance(B)).toBe(5 * MICRO);
  });
}

module.exports = { runConcurrencySuite };
