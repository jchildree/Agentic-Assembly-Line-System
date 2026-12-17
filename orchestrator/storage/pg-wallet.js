'use strict';

const { toMicros, fromMicros, applyMargin } = require('../money-math');

const usd = micros => Number(fromMicros(micros));

class InsufficientBalance extends Error {
  constructor(tenantId, balanceMicros, requiredMicros) {
    super(`insufficient balance for tenant ${tenantId}`);
    this.name = 'InsufficientBalance';
    this.code = 'INSUFFICIENT_BALANCE';
    this.balanceUsd = usd(balanceMicros);
    this.requiredUsd = usd(requiredMicros);
  }
}

function requireTenantId(tenantId) {
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new Error('tenantId is required (non-empty string)');
  }
}

function requireIdemKey(idemKey) {
  if (typeof idemKey !== 'string' || idemKey.trim().length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
}

function parseMicros(text) {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) {
    throw new Error('ledger balance is outside the safe integer range');
  }
  return n;
}

// Ledger rows store a positive amount_micros; kind carries the sign.
async function balanceMicros(queryable, tenantId) {
  const { rows } = await queryable.query(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'credit' THEN amount_micros ELSE -amount_micros END), 0)::text AS total
       FROM ledger_entries WHERE tenant_id = $1`,
    [tenantId]
  );
  return parseMicros(rows[0].total);
}

async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function creditWallet(pool, tenantId, { amountUsd, stripeRef, idemKey } = {}) {
  requireTenantId(tenantId);
  requireIdemKey(idemKey);
  const amountMicros = toMicros(amountUsd);
  if (amountMicros <= 0) {
    throw new Error('amountUsd must be at least one micro-dollar');
  }
  await pool.query(
    `INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key, stripe_ref)
     VALUES ($1, 'credit', $2, $3, $4)
     ON CONFLICT (tenant_id, idem_key) DO NOTHING`,
    [tenantId, amountMicros, idemKey, stripeRef || null]
  );
  return balanceOf(pool, tenantId);
}

async function balanceOf(queryable, tenantId) {
  requireTenantId(tenantId);
  return usd(await balanceMicros(queryable, tenantId));
}

async function hasSufficientBalance(queryable, tenantId, requiredUsd) {
  requireTenantId(tenantId);
  const requiredMicros = toMicros(requiredUsd);
  return (await balanceMicros(queryable, tenantId)) >= requiredMicros;
}

// provider, model and token counts are accepted for call-site parity with the
// file wallet but the current ledger_entries schema has no columns for them.
async function debitWallet(pool, tenantId, { runId, idemKey, providerCostUsd, marginMultiplier } = {}) {
  requireTenantId(tenantId);
  requireIdemKey(idemKey);
  const markedUpMicros = applyMargin(toMicros(providerCostUsd), marginMultiplier);
  if (markedUpMicros < 0) {
    throw new RangeError('providerCostUsd must be >= 0');
  }

  return withTx(pool, async client => {
    // Serialise debits per tenant on the tenants row (the lock anchor).
    const locked = await client.query('SELECT tenant_id FROM tenants WHERE tenant_id = $1 FOR UPDATE', [
      tenantId,
    ]);
    if (locked.rowCount === 0) {
      throw new Error(`unknown tenant ${tenantId}`);
    }

    const seen = await client.query('SELECT 1 FROM ledger_entries WHERE tenant_id = $1 AND idem_key = $2', [
      tenantId,
      idemKey,
    ]);
    const balance = await balanceMicros(client, tenantId);
    if (seen.rowCount > 0) {
      return usd(balance);
    }
    if (balance < markedUpMicros) {
      throw new InsufficientBalance(tenantId, balance, markedUpMicros);
    }
    if (markedUpMicros === 0) {
      return usd(balance);
    }

    await client.query(
      `INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key, run_id)
       VALUES ($1, 'debit', $2, $3, $4)
       ON CONFLICT (tenant_id, idem_key) DO NOTHING`,
      [tenantId, markedUpMicros, idemKey, runId || null]
    );
    return usd(balance - markedUpMicros);
  });
}

module.exports = {
  InsufficientBalance,
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
};
