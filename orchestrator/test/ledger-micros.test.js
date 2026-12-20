'use strict';

const { amountMicrosOf, providerCostMicrosOf, markedUpMicrosOf } = require('../ledger-micros');

describe('ledger row readers', () => {
  test('prefer the micro field', () => {
    expect(amountMicrosOf({ kind: 'credit', amount_micros: 5000000, amount_usd: 9 })).toBe(5000000);
    expect(providerCostMicrosOf({ kind: 'debit', provider_cost_micros: 75000, provider_cost_usd: 1 })).toBe(75000);
    expect(markedUpMicrosOf({ kind: 'debit', marked_up_price_micros: 120000 })).toBe(120000);
    expect(markedUpMicrosOf({ kind: 'debit', marked_up_micros: 130000 })).toBe(130000);
  });

  test('fall back to legacy USD floats converted with toMicros', () => {
    expect(amountMicrosOf({ kind: 'credit', amount_usd: 5 })).toBe(5000000);
    expect(providerCostMicrosOf({ kind: 'debit', provider_cost_usd: 0.075 })).toBe(75000);
    expect(markedUpMicrosOf({ kind: 'debit', marked_up_price_usd: 0.1125 })).toBe(112500);
  });

  test('missing fields read as zero', () => {
    expect(markedUpMicrosOf({ kind: 'debit' })).toBe(0);
  });
});
