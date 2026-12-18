'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
} = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');
const { createTenantContext } = require('../tenant-scope');

let baseRunsDir;

beforeEach(() => {
  baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-test-'));
});

afterEach(() => {
  fs.rmSync(baseRunsDir, { recursive: true, force: true });
});

describe('creditWallet / balanceOf', () => {
  test('a single credit yields that balance', () => {
    const ctx = createTenantContext('acme');
    const bal = creditWallet(baseRunsDir, ctx, {
      amountUsd: 10,
      stripeRef: 'pi_1',
      idemKey: 'evt_1',
    });
    expect(bal).toBe(10);
    expect(balanceOf(baseRunsDir, ctx)).toBe(10);
  });
});

describe('debitWallet', () => {
  test('debit applies the margin (cost 1.00 at margin 1.5 -> -1.50)', () => {
    const ctx = createTenantContext('acme');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'evt_1' });
    const bal = debitWallet(
      baseRunsDir,
      ctx,
      { idemKey: 'k1',
        provider: 'anthropic',
        model: 'opus',
        tokensIn: 100,
        tokensOut: 50,
        providerCostUsd: 1.0,
        runId: 'run_1',
      },
      1.5
    );
    expect(bal).toBe(8.5);
    expect(balanceOf(baseRunsDir, ctx)).toBe(8.5);
  });

  test('credit then several debits -> balance = credits - sum(marked_up)', () => {
    const ctx = createTenantContext('acme');
    creditWallet(baseRunsDir, ctx, { amountUsd: 100, idemKey: 'evt_1' });
    debitWallet(
      baseRunsDir,
      ctx,
      { idemKey: 'k2', provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 2.0 },
      1.5
    ); // -3.00
    debitWallet(
      baseRunsDir,
      ctx,
      { idemKey: 'k3', provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 4.0 },
      1.25
    ); // -5.00
    expect(balanceOf(baseRunsDir, ctx)).toBe(92);
  });
});

describe('idempotency', () => {
  test('credit twice with same idemKey appends only one row', () => {
    const ctx = createTenantContext('acme');
    const b1 = creditWallet(baseRunsDir, ctx, { amountUsd: 25, idemKey: 'evt_dup' });
    const b2 = creditWallet(baseRunsDir, ctx, { amountUsd: 25, idemKey: 'evt_dup' });
    expect(b1).toBe(25);
    expect(b2).toBe(25);
    expect(balanceOf(baseRunsDir, ctx)).toBe(25);

    const rows = readTenantLedger(baseRunsDir, ctx);
    const credits = rows.filter(
      r => r.kind === 'credit' && r.idem_key === 'evt_dup'
    );
    expect(credits.length).toBe(1);
  });
});

describe('tenant isolation', () => {
  test('tenant A activity does not affect tenant B', () => {
    const a = createTenantContext('aaa');
    const b = createTenantContext('bbb');
    creditWallet(baseRunsDir, a, { amountUsd: 50, idemKey: 'a_evt' });
    debitWallet(
      baseRunsDir,
      a,
      { idemKey: 'k4', provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 10 },
      1.0
    );
    expect(balanceOf(baseRunsDir, a)).toBe(40);
    expect(balanceOf(baseRunsDir, b)).toBe(0);

    creditWallet(baseRunsDir, b, { amountUsd: 5, idemKey: 'b_evt' });
    expect(balanceOf(baseRunsDir, b)).toBe(5);
    expect(balanceOf(baseRunsDir, a)).toBe(40);
  });
});

describe('hasSufficientBalance', () => {
  test('true when balance > required, false when below', () => {
    const ctx = createTenantContext('acme');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'evt_1' });
    expect(hasSufficientBalance(baseRunsDir, ctx, 5)).toBe(true);
    expect(hasSufficientBalance(baseRunsDir, ctx, 20)).toBe(false);
  });

  test('exactly-equal boundary is true', () => {
    const ctx = createTenantContext('acme');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'evt_1' });
    expect(hasSufficientBalance(baseRunsDir, ctx, 10)).toBe(true);
  });
});

describe('validation', () => {
  test('amountUsd <= 0 throws', () => {
    const ctx = createTenantContext('acme');
    expect(() => creditWallet(baseRunsDir, ctx, { amountUsd: 0, idemKey: 'k' })).toThrow();
    expect(() => creditWallet(baseRunsDir, ctx, { amountUsd: -5, idemKey: 'k' })).toThrow();
  });

  test('missing idemKey throws', () => {
    const ctx = createTenantContext('acme');
    expect(() => creditWallet(baseRunsDir, ctx, { amountUsd: 5 })).toThrow();
    expect(() => creditWallet(baseRunsDir, ctx, { amountUsd: 5, idemKey: '' })).toThrow();
  });

  test('marginMultiplier < 1 throws', () => {
    const ctx = createTenantContext('acme');
    expect(() =>
      debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k5', provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1 },
        0.5
      )
    ).toThrow();
  });

  test('providerCostUsd < 0 throws', () => {
    const ctx = createTenantContext('acme');
    expect(() =>
      debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k6', provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: -1 },
        1.5
      )
    ).toThrow();
  });
});

describe('micros API and telescoping debit', () => {
  const { applyMargin, toMicros } = require('../money-math');
  const { creditWalletMicros, debitWalletMicros, balanceOfMicros } = require('../wallet');
  const base = { provider: 'anthropic', model: 'x', tokensIn: 1, tokensOut: 1, runId: 'r' };

  test('credit rows carry amount_micros; usd wrapper converts at the boundary', () => {
    const ctx = createTenantContext('acme');
    creditWallet(baseRunsDir, ctx, { amountMicros: 5000000, idemKey: 'e1' });
    creditWallet(baseRunsDir, ctx, { amountUsd: 1.5, idemKey: 'e2' });
    const credits = readTenantLedger(baseRunsDir, ctx).filter(r => r.kind === 'credit');
    expect(credits.map(r => r.amount_micros)).toEqual([5000000, 1500000]);
    expect(balanceOfMicros(baseRunsDir, ctx)).toBe(6500000);
    expect(() => creditWallet(baseRunsDir, ctx, { amountMicros: 1.5, idemKey: 'e3' })).toThrow();
    expect(() => creditWallet(baseRunsDir, ctx, { amountMicros: 0, idemKey: 'e4' })).toThrow();
  });

  test('two debits with prior cumulative sum to applyMargin of the total', () => {
    const ctx = createTenantContext('tel');
    const m = 1.37;
    debitWalletMicros(baseRunsDir, ctx, { idemKey: 'k7', ...base, providerCostMicros: 75000, priorCumulativeMicros: 0 }, m);
    debitWalletMicros(baseRunsDir, ctx, { idemKey: 'k8', ...base, providerCostMicros: 3000, priorCumulativeMicros: 75000 }, m);
    const debits = readTenantLedger(baseRunsDir, ctx).filter(r => r.kind === 'debit');
    expect(debits.reduce((a, r) => a + r.marked_up_price_micros, 0)).toBe(applyMargin(78000, m));
    expect(debits[1].cumulative_cost_micros).toBe(78000);
  });

  test('default margin 1.15: balance falls by applyMargin of the cost', () => {
    const ctx = createTenantContext('m115');
    creditWalletMicros(baseRunsDir, ctx, { amountMicros: toMicros(10), idemKey: 'e1' });
    debitWalletMicros(baseRunsDir, ctx, { idemKey: 'k9', ...base, providerCostMicros: 1000000 }, 1.15);
    expect(balanceOfMicros(baseRunsDir, ctx)).toBe(10000000 - 1150000);
  });

  test('rejects non-integer providerCostMicros and margin below 1', () => {
    const ctx = createTenantContext('guard');
    expect(() => debitWallet(baseRunsDir, ctx, { idemKey: 'k10', providerCostMicros: 1.5, priorCumulativeMicros: 0 }, 1.5)).toThrow();
    expect(() => debitWallet(baseRunsDir, ctx, { idemKey: 'k11', providerCostMicros: 1, priorCumulativeMicros: 0 }, 0.9)).toThrow();
    expect(() => debitWallet(baseRunsDir, ctx, { idemKey: 'k12', providerCostMicros: 1, priorCumulativeMicros: -1 }, 1.5)).toThrow();
  });
});

describe('debitWallet idemKey', () => {
  const debitArgs = idemKey => ({
    provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1,
    providerCostUsd: 1, runId: 'run-a1', idemKey,
  });

  test('throws when idemKey is missing or empty', () => {
    const ctx = createTenantContext('idem-t');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'seed' });
    expect(() => debitWallet(baseRunsDir, ctx, debitArgs(undefined), 1)).toThrow(/idemKey is required/);
    expect(() => debitWallet(baseRunsDir, ctx, debitArgs(''), 1)).toThrow(/idemKey is required/);
    expect(readTenantLedger(baseRunsDir, ctx).filter(r => r.kind === 'debit')).toHaveLength(0);
  });

  test('a replayed key writes no second row and leaves the balance unchanged', () => {
    const ctx = createTenantContext('idem-t');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'seed' });
    const first = debitWallet(baseRunsDir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    const replay = debitWallet(baseRunsDir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    expect(replay).toBe(first);
    const debits = readTenantLedger(baseRunsDir, ctx).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(1);
    expect(debits[0].idem_key).toBe('run-a1:build-ai:1');
  });

  test('distinct keys for the same run both debit', () => {
    const ctx = createTenantContext('idem-t');
    creditWallet(baseRunsDir, ctx, { amountUsd: 10, idemKey: 'seed' });
    debitWallet(baseRunsDir, ctx, debitArgs('run-a1:input-ai:1'), 1);
    debitWallet(baseRunsDir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    expect(readTenantLedger(baseRunsDir, ctx).filter(r => r.kind === 'debit')).toHaveLength(2);
  });
});
