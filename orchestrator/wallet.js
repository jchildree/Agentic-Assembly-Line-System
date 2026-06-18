'use strict';

// ADR-022 Metered Reseller Billing and Wallet Architecture.
// Per-tenant prepaid wallet backed by the unified append-only tenant ledger
// (tenant-ledger.js). Balance is DERIVED by folding credit/debit rows -- it is
// never stored as a mutable field -- which keeps the wallet auditable and makes
// idempotency checkable. Money is plain USD floats, rounded to cents to avoid
// float drift. Token pricing is computed elsewhere and passed in here.

const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');

// Round money to cents to avoid floating-point drift on compare/return.
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function creditWallet(baseRunsDir, tenantContext, { amountUsd, stripeRef, idemKey } = {}) {
  if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
    throw new Error('amountUsd must be a finite number > 0');
  }
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }

  // IDEMPOTENT: a credit with this idem_key already landed -- do not double
  // credit on a Stripe webhook retry (ADR-022). Return the current balance.
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  if (rows.some(row => row && row.idem_key === idemKey)) {
    return balanceOf(baseRunsDir, tenantContext);
  }

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'credit',
    amount_usd: round2(amountUsd),
    stripe_ref: stripeRef || null,
    idem_key: idemKey,
  });

  return balanceOf(baseRunsDir, tenantContext);
}

function debitWallet(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostUsd, runId } = {},
  marginMultiplier
) {
  if (!isFiniteNumber(providerCostUsd) || providerCostUsd < 0) {
    throw new Error('providerCostUsd must be a finite number >= 0');
  }
  if (!isFiniteNumber(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }

  const markedUpPriceUsd = round2(providerCostUsd * marginMultiplier);

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_usd: round2(providerCostUsd),
    marked_up_price_usd: markedUpPriceUsd,
    run_id: runId || null,
  });

  return balanceOf(baseRunsDir, tenantContext);
}

function balanceOf(baseRunsDir, tenantContext) {
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  let total = 0;
  for (const row of rows) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += Number(row.amount_usd) || 0;
    } else if (row.kind === 'debit') {
      total -= Number(row.marked_up_price_usd) || 0;
    }
    // Ignore rows whose kind is neither credit nor debit.
  }
  return round2(total);
}

function hasSufficientBalance(baseRunsDir, tenantContext, requiredUsd) {
  return balanceOf(baseRunsDir, tenantContext) >= round2(requiredUsd);
}

module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
};
