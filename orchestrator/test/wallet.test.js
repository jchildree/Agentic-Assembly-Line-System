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
      {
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
      { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 2.0 },
      1.5
    ); // -3.00
    debitWallet(
      baseRunsDir,
      ctx,
      { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 4.0 },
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
      { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 10 },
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
        { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1 },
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
        { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: -1 },
        1.5
      )
    ).toThrow();
  });
});
