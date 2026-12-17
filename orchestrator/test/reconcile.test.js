'use strict';

const { reconcileByProvider } = require('../reconcile');

const rows = [
  { kind: 'credit', amount_usd: 100 },
  { kind: 'debit', provider: 'anthropic', provider_cost_usd: 9.0 },
  { kind: 'debit', provider: 'anthropic', provider_cost_usd: 6.0 },
  { kind: 'debit', provider: 'google', provider_cost_usd: 35.0 },
  { kind: 'debit', provider: 'openai', provider_cost_usd: 50.0 },
];

describe('C10-07 reconcileByProvider', () => {
  test('sums debit provider_cost_usd per provider and matches invoices within tolerance', () => {
    const out = reconcileByProvider(rows, { anthropic: 15.0, google: 35.0, openai: 50.0 });
    const a = out.find((r) => r.provider === 'anthropic');
    expect(a.ledgerTotal).toBe(15.0);
    expect(a.invoiceTotal).toBe(15.0);
    expect(a.delta).toBe(0);
    expect(a.reconciled).toBe(true);
    expect(out.every((r) => r.reconciled)).toBe(true);
  });

  test('ignores credit rows (only metered spend reconciles)', () => {
    const out = reconcileByProvider(rows, { anthropic: 15, google: 35, openai: 50 });
    const total = out.reduce((s, r) => s + r.ledgerTotal, 0);
    expect(total).toBe(100);
  });

  test('flags a provider whose invoice exceeds the ledger beyond tolerance', () => {
    const out = reconcileByProvider(rows, { anthropic: 20.0, google: 35, openai: 50 });
    const a = out.find((r) => r.provider === 'anthropic');
    expect(a.delta).toBe(-5.0);
    expect(a.reconciled).toBe(false);
  });

  test('a provider in the ledger but absent from invoices reconciles against 0 and flags', () => {
    const out = reconcileByProvider(
      [{ kind: 'debit', provider: 'anthropic', provider_cost_usd: 9.0 }],
      {}
    );
    expect(out[0].invoiceTotal).toBe(0);
    expect(out[0].reconciled).toBe(false);
  });

  test('penny drift within tolerance still reconciles', () => {
    const out = reconcileByProvider(
      [{ kind: 'debit', provider: 'openai', provider_cost_usd: 50.0 }],
      { openai: 50.009 },
      { toleranceUsd: 0.01 }
    );
    expect(out[0].reconciled).toBe(true);
  });

  test('fails closed on a non-array ledger', () => {
    expect(() => reconcileByProvider(null, {})).toThrow();
  });

  test('ledger sum is exact integer micros across many debits', () => {
    const many = Array.from({ length: 10 }, () => ({ kind: 'debit', provider: 'anthropic', provider_cost_micros: 100000 }));
    const [r] = reconcileByProvider(many, { anthropic: 1 });
    expect(r.ledgerMicros).toBe(1000000);
    expect(r.deltaMicros).toBe(0);
    expect(r.reconciled).toBe(true);
  });
});
