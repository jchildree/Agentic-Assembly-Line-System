'use strict';

// ADR-022 Metered Reseller Billing and Wallet Architecture.
// Per-tenant prepaid wallet backed by the unified append-only tenant ledger
// (tenant-ledger.js). Balance is DERIVED by folding credit/debit rows -- it is
// never stored as a mutable field -- which keeps the wallet auditable and makes
// idempotency checkable. Money is plain USD floats, rounded to cents to avoid
// float drift. Token pricing is computed elsewhere and passed in here.

const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber, toMicros, fromMicros } = require('./money-math');

const microsToUsd = m => Number(fromMicros(m));
const isMicros = Number.isSafeInteger;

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

function creditMicrosOf(row) {
  return isMicros(row.amount_micros) ? row.amount_micros : toMicros(Number(row.amount_usd) || 0);
}

function debitMicrosOf(row) {
  return isMicros(row.marked_up_micros)
    ? row.marked_up_micros
    : toMicros(Number(row.marked_up_price_usd) || 0);
}

function balanceOfMicros(baseRunsDir, tenantContext) {
  let total = 0;
  for (const row of readTenantLedger(baseRunsDir, tenantContext)) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += creditMicrosOf(row);
    } else if (row.kind === 'debit') {
      total -= debitMicrosOf(row);
    }
  }
  return total;
}

function balanceOf(baseRunsDir, tenantContext) {
  return round2(microsToUsd(balanceOfMicros(baseRunsDir, tenantContext)));
}

function hasSufficientBalance(baseRunsDir, tenantContext, requiredUsd) {
  return balanceOf(baseRunsDir, tenantContext) >= round2(requiredUsd);
}

function creditWalletMicros(baseRunsDir, tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
  if (!isMicros(amountMicros) || amountMicros <= 0) {
    throw new Error('amountMicros must be a positive safe integer');
  }
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  if (!rows.some(row => row && row.idem_key === idemKey)) {
    appendTenantLedgerEntry(baseRunsDir, tenantContext, {
      kind: 'credit',
      amount_micros: amountMicros,
      stripe_ref: stripeRef || null,
      idem_key: idemKey,
    });
  }
  return balanceOfMicros(baseRunsDir, tenantContext);
}

function debitWalletMicros(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostMicros, runId } = {},
  marginMultiplier
) {
  if (!isMicros(providerCostMicros) || providerCostMicros < 0) {
    throw new Error('providerCostMicros must be a non-negative safe integer');
  }
  if (!isFiniteNumber(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }
  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_micros: providerCostMicros,
    marked_up_micros: Math.round(providerCostMicros * marginMultiplier),
    run_id: runId || null,
  });
  return balanceOfMicros(baseRunsDir, tenantContext);
}

function hasSufficientBalanceMicros(baseRunsDir, tenantContext, requiredMicros) {
  if (!isMicros(requiredMicros)) {
    throw new Error('requiredMicros must be a safe integer');
  }
  return balanceOfMicros(baseRunsDir, tenantContext) >= requiredMicros;
}

module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
  creditWalletMicros,
  debitWalletMicros,
  balanceOfMicros,
  hasSufficientBalanceMicros,
};
