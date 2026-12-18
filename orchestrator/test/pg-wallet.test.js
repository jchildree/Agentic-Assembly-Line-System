'use strict';

const { testPool, resetDb, ensureTenant, ledgerRows } = require('./helpers/pg-test-support');
const wallet = require('../storage/pg-wallet');

const { InsufficientBalance } = wallet;
const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDb('pg wallet (Postgres-specific behaviour)', () => {
  let pool;

  beforeEach(async () => {
    pool = testPool(10);
    await resetDb(pool);
    await ensureTenant(pool, 'acme');
  });

  afterEach(async () => {
    await pool.end();
  });

  test('creditWallet rejects an empty idemKey before writing anything', async () => {
    await expect(wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: '' })).rejects.toThrow(
      'idemKey is required'
    );
    expect(await ledgerRows(pool, 'acme')).toEqual([]);
  });

  test('debitWallet rejects a missing idemKey before writing anything', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    await expect(
      wallet.debitWallet(pool, 'acme', { runId: 'run_x', providerCostUsd: 1, marginMultiplier: 1 })
    ).rejects.toThrow('idemKey is required');
    expect(await ledgerRows(pool, 'acme')).toHaveLength(1);
  });

  test('debitWallet rejects a margin multiplier below 1', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    await expect(
      wallet.debitWallet(pool, 'acme', {
        runId: 'r',
        idemKey: 'run:r:debit',
        providerCostUsd: 1,
        marginMultiplier: 0.9,
      })
    ).rejects.toThrow(RangeError);
  });

  test('InsufficientBalance carries a stable code and both amounts in USD', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    const err = await wallet
      .debitWallet(pool, 'acme', {
        runId: 'run_1',
        idemKey: 'run:run_1:debit',
        providerCostUsd: 1,
        marginMultiplier: 1.5,
      })
      .catch(e => e);
    expect(err).toBeInstanceOf(InsufficientBalance);
    expect(err.code).toBe('INSUFFICIENT_BALANCE');
    expect(err.balanceUsd).toBe(1);
    expect(err.requiredUsd).toBe(1.5);
  });

  test('a rejected debit leaves the ledger unchanged', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    await expect(
      wallet.debitWallet(pool, 'acme', {
        runId: 'run_1',
        idemKey: 'run:run_1:debit',
        providerCostUsd: 1,
        marginMultiplier: 1.5,
      })
    ).rejects.toBeInstanceOf(InsufficientBalance);
    expect(await ledgerRows(pool, 'acme')).toHaveLength(1);
    expect(await wallet.balanceOf(pool, 'acme')).toBe(1);
  });

  test('marked-up price is computed in integer micro-dollars', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    const bal = await wallet.debitWallet(pool, 'acme', {
      runId: 'run_2',
      idemKey: 'run:run_2:debit',
      providerCostUsd: 0.1,
      marginMultiplier: 1.3,
    });
    expect(bal).toBe(0.87);
    const rows = await ledgerRows(pool, 'acme');
    expect(rows[1]).toEqual({
      kind: 'debit',
      amount_micros: '130000',
      idem_key: 'run:run_2:debit',
      run_id: 'run_2',
    });
  });

  test('a 15 percent markup on 1.00 charges exactly 1.15', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 2, idemKey: 'evt_1' });
    const bal = await wallet.debitWallet(pool, 'acme', {
      runId: 'run_3',
      idemKey: 'run:run_3:debit',
      providerCostUsd: 1,
      marginMultiplier: 1.15,
    });
    expect(bal).toBe(0.85);
  });

  test('debits telescope over priorCumulativeMicros and persist usage columns', async () => {
    const { applyMargin } = require('../money-math');
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    const base = { runId: 'run_t', marginMultiplier: 1.37, provider: 'claude', model: 'm', tokensIn: 3, tokensOut: 4 };
    await wallet.debitWallet(pool, 'acme', { ...base, idemKey: 'run_t:input-ai:1', providerCostMicros: 75000, priorCumulativeMicros: 0 });
    await wallet.debitWallet(pool, 'acme', { ...base, idemKey: 'run_t:build-ai:1', providerCostMicros: 3000, priorCumulativeMicros: 75000 });
    const { rows } = await pool.query(
      `SELECT amount_micros::text AS amount, provider, model, tokens_in::int AS tokens_in,
              provider_cost_micros::text AS cost, cumulative_cost_micros::text AS cumulative
         FROM ledger_entries WHERE tenant_id = 'acme' AND kind = 'debit' ORDER BY entry_id`
    );
    expect(rows.reduce((a, r) => a + Number(r.amount), 0)).toBe(applyMargin(78000, 1.37));
    expect(rows[1]).toMatchObject({ provider: 'claude', model: 'm', tokens_in: 3, cost: '3000', cumulative: '78000' });
  });

  test('concurrent debits cannot overdraft the wallet', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    const attempts = Array.from({ length: 10 }, (_, i) =>
      wallet.debitWallet(pool, 'acme', {
        runId: `run_c${i}`,
        idemKey: `run:run_c${i}:debit`,
        providerCostUsd: 1,
        marginMultiplier: 1,
      })
    );
    const results = await Promise.allSettled(attempts);
    const ok = results.filter(r => r.status === 'fulfilled');
    const failed = results.filter(r => r.status === 'rejected');
    expect(ok).toHaveLength(5);
    expect(failed).toHaveLength(5);
    failed.forEach(r => expect(r.reason).toBeInstanceOf(InsufficientBalance));
    expect(await wallet.balanceOf(pool, 'acme')).toBe(0);
    const debits = (await ledgerRows(pool, 'acme')).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(5);
  });

  test('concurrent duplicate debits charge exactly once', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 10, idemKey: 'evt_seed' });
    const same = {
      runId: 'run_dup',
      idemKey: 'run:run_dup:debit',
      providerCostUsd: 1,
      marginMultiplier: 1,
    };
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => wallet.debitWallet(pool, 'acme', same))
    );
    expect(results.every(r => r.status === 'fulfilled')).toBe(true);
    expect(await wallet.balanceOf(pool, 'acme')).toBe(9);
    const debits = (await ledgerRows(pool, 'acme')).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(1);
  });

  test('hasSufficientBalance compares integer micros, not floats', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 0.3, idemKey: 'evt_1' });
    expect(await wallet.hasSufficientBalance(pool, 'acme', 0.3)).toBe(true);
    expect(await wallet.hasSufficientBalance(pool, 'acme', 0.300001)).toBe(false);
  });
});
