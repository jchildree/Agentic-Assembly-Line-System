'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const legacy = require('../wallet');
const {
  creditWalletMicros,
  debitWalletMicros,
  balanceOfMicros,
  hasSufficientBalanceMicros,
} = require('../wallet');
const { createTenantContext } = require('../tenant-scope');
const { readTenantLedger } = require('../tenant-ledger');

let runsDir;
const acme = createTenantContext('acme');

beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-micros-'));
});

afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
});

describe('creditWalletMicros', () => {
  test('credits integer micros and returns the micro balance', () => {
    const bal = creditWalletMicros(runsDir, acme, { amountMicros: 5000000, stripeRef: 'pi_m1', idemKey: 'm1' });
    expect(bal).toBe(5000000);
    expect(balanceOfMicros(runsDir, acme)).toBe(5000000);
  });

  test('writes amount_micros, not amount_usd', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 250000, idemKey: 'm2' });
    const row = readTenantLedger(runsDir, acme).find(r => r.idem_key === 'm2');
    expect(row.amount_micros).toBe(250000);
    expect(row.amount_usd).toBeUndefined();
  });

  test('a repeated idemKey credits once', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 1000000, idemKey: 'dup' });
    const bal = creditWalletMicros(runsDir, acme, { amountMicros: 1000000, idemKey: 'dup' });
    expect(bal).toBe(1000000);
  });

  test('rejects non-integer, zero, negative and non-number amounts', () => {
    for (const bad of [0, -1, 1.5, '5', NaN, Infinity]) {
      expect(() => creditWalletMicros(runsDir, acme, { amountMicros: bad, idemKey: 'k' + String(bad) })).toThrow(/amountMicros/);
    }
  });

  test('requires a non-empty idemKey', () => {
    expect(() => creditWalletMicros(runsDir, acme, { amountMicros: 1 })).toThrow(/idemKey/);
  });
});

describe('debitWalletMicros', () => {
  test('charges round(cost * margin) micros', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 5000000, idemKey: 'd0' });
    const bal = debitWalletMicros(runsDir, acme, { idemKey: 'k1', provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostMicros: 1000000, runId: 'r1' }, 1.5);
    expect(bal).toBe(3500000);
    const row = readTenantLedger(runsDir, acme).find(r => r.kind === 'debit');
    expect(row.provider_cost_micros).toBe(1000000);
    expect(row.marked_up_price_micros).toBe(1500000);
  });

  test('rounds the marked-up charge to a whole micro', () => {
    debitWalletMicros(runsDir, acme, { idemKey: 'k2', providerCostMicros: 333333, provider: 'p', model: 'm', tokensIn: 0, tokensOut: 0 }, 1.5);
    const row = readTenantLedger(runsDir, acme).find(r => r.kind === 'debit');
    expect(row.marked_up_price_micros).toBe(Math.round(333333 * 1.5));
    expect(Number.isInteger(row.marked_up_price_micros)).toBe(true);
    expect(row).not.toHaveProperty('marked_up_micros');
  });

  test('rejects a margin below 1 and a negative or fractional cost', () => {
    expect(() => debitWalletMicros(runsDir, acme, { idemKey: 'k3', providerCostMicros: 1 }, 0.9)).toThrow(/marginMultiplier/);
    expect(() => debitWalletMicros(runsDir, acme, { idemKey: 'k4', providerCostMicros: -1 }, 1)).toThrow(/providerCostMicros/);
    expect(() => debitWalletMicros(runsDir, acme, { idemKey: 'k5', providerCostMicros: 1.5 }, 1)).toThrow(/providerCostMicros/);
  });
});

describe('balances mixing legacy USD rows and micro rows', () => {
  test('balanceOfMicros folds legacy amount_usd and marked_up_price_usd rows', () => {
    legacy.creditWallet(runsDir, acme, { amountUsd: 12.5, stripeRef: 'pi_l', idemKey: 'legacy-1' });
    legacy.debitWallet(runsDir, acme, { idemKey: 'k6', provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1, runId: 'r0' }, 1.5);
    creditWalletMicros(runsDir, acme, { amountMicros: 500000, idemKey: 'micro-1' });
    expect(balanceOfMicros(runsDir, acme)).toBe(11500000);
    expect(legacy.balanceOf(runsDir, acme)).toBe(11.5);
  });

  test('hasSufficientBalanceMicros is inclusive at the boundary', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 2000000, idemKey: 'b1' });
    expect(hasSufficientBalanceMicros(runsDir, acme, 2000000)).toBe(true);
    expect(hasSufficientBalanceMicros(runsDir, acme, 2000001)).toBe(false);
  });

  test('hasSufficientBalanceMicros rejects a non-integer requirement', () => {
    expect(() => hasSufficientBalanceMicros(runsDir, acme, 1.5)).toThrow(/requiredMicros/);
  });
});
