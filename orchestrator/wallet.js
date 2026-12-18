'use strict';

// ADR-022 Metered Reseller Billing and Wallet Architecture.
// Per-tenant prepaid wallet backed by the unified append-only tenant ledger
// (tenant-ledger.js). Balance is DERIVED by folding credit/debit rows -- it is
// never stored as a mutable field -- which keeps the wallet auditable and makes
// idempotency checkable. Money is integer micro-dollars (money-math.js); the
// non-Micros functions are USD-view wrappers. Token pricing is computed elsewhere.

const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');
const { isFiniteNumber, isMicros, toMicros, fromMicros, applyMargin, round2 } = require('./money-math');
const { amountMicrosOf, markedUpMicrosOf } = require('./ledger-micros');

const microsToUsd = m => Number(fromMicros(m));
const nonNegMicros = v => isMicros(v) && v >= 0;

function appendCreditOnce(baseRunsDir, tenantContext, amountMicros, stripeRef, idemKey) {
  if (!isMicros(amountMicros) || amountMicros <= 0) {
    throw new Error('amountMicros must be a positive safe integer');
  }
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
  // IDEMPOTENT: a credit with this idem_key already landed -- do not double
  // credit on a Stripe webhook retry (ADR-022).
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  if (!rows.some(row => row && row.idem_key === idemKey)) {
    appendTenantLedgerEntry(baseRunsDir, tenantContext, {
      kind: 'credit',
      amount_micros: amountMicros,
      stripe_ref: stripeRef || null,
      idem_key: idemKey,
    });
  }
}

// The debit is the margin DELTA over the run's cumulative provider cost:
// applyMargin(prior + cost) - applyMargin(prior). Summed over a run it telescopes
// to applyMargin(total) - applyMargin(start), so per-phase rounding cannot drift
// from the margin applied to the run total. Rows carry both marked_up_price_micros
// (canonical) and marked_up_micros (kept for earlier readers).
function appendDebit(baseRunsDir, tenantContext, args, marginMultiplier) {
  const { provider, model, tokensIn, tokensOut, providerCostMicros, runId, idemKey } = args;
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
  const priorCumulativeMicros = args.priorCumulativeMicros === undefined ? 0 : args.priorCumulativeMicros;
  if (!nonNegMicros(providerCostMicros)) {
    throw new Error('providerCostMicros must be a non-negative safe integer');
  }
  if (!nonNegMicros(priorCumulativeMicros)) {
    throw new Error('priorCumulativeMicros must be a non-negative safe integer');
  }
  if (!isFiniteNumber(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }

  // IDEMPOTENT: same key as pg (tenant_id, idem_key) uniqueness. A retried
  // debit for the same phase execution must not charge twice.
  if (readTenantLedger(baseRunsDir, tenantContext).some(row => row && row.idem_key === idemKey)) {
    return false;
  }

  const cumulativeMicros = priorCumulativeMicros + providerCostMicros;
  const markedUpMicros = applyMargin(cumulativeMicros, marginMultiplier)
    - applyMargin(priorCumulativeMicros, marginMultiplier);

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_micros: providerCostMicros,
    cumulative_cost_micros: cumulativeMicros,
    marked_up_price_micros: markedUpMicros,
    marked_up_micros: markedUpMicros,
    run_id: runId || null,
    idem_key: idemKey,
  });
  return true;
}

function balanceOfMicros(baseRunsDir, tenantContext) {
  let total = 0;
  for (const row of readTenantLedger(baseRunsDir, tenantContext)) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += amountMicrosOf(row);
    } else if (row.kind === 'debit') {
      total -= markedUpMicrosOf(row);
    }
  }
  return total;
}

function hasSufficientBalanceMicros(baseRunsDir, tenantContext, requiredMicros) {
  if (!nonNegMicros(requiredMicros)) {
    throw new Error('requiredMicros must be a non-negative safe integer');
  }
  return balanceOfMicros(baseRunsDir, tenantContext) >= requiredMicros;
}

function creditWalletMicros(baseRunsDir, tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
  appendCreditOnce(baseRunsDir, tenantContext, amountMicros, stripeRef, idemKey);
  return balanceOfMicros(baseRunsDir, tenantContext);
}

function debitWalletMicros(baseRunsDir, tenantContext, args = {}, marginMultiplier) {
  appendDebit(baseRunsDir, tenantContext, args, marginMultiplier);
  return balanceOfMicros(baseRunsDir, tenantContext);
}

// USD-view API kept for callers that still render dollars (server, services,
// runs-estimator). amountMicros / providerCostMicros are preferred; the *Usd
// inputs are converted once at this boundary.
function balanceOf(baseRunsDir, tenantContext) {
  return round2(microsToUsd(balanceOfMicros(baseRunsDir, tenantContext)));
}

function hasSufficientBalance(baseRunsDir, tenantContext, requiredUsd) {
  return balanceOfMicros(baseRunsDir, tenantContext) >= toMicros(requiredUsd);
}

function creditWallet(baseRunsDir, tenantContext, { amountMicros, amountUsd, stripeRef, idemKey } = {}) {
  let micros = amountMicros;
  if (micros === undefined) {
    if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
      throw new Error('amountMicros must be a positive safe integer');
    }
    micros = toMicros(amountUsd);
  }
  appendCreditOnce(baseRunsDir, tenantContext, micros, stripeRef, idemKey);
  return balanceOf(baseRunsDir, tenantContext);
}

function debitWallet(baseRunsDir, tenantContext, args = {}, marginMultiplier) {
  let micros = args.providerCostMicros;
  if (micros === undefined && args.providerCostUsd !== undefined) {
    if (!isFiniteNumber(args.providerCostUsd) || args.providerCostUsd < 0) {
      throw new Error('providerCostMicros must be a non-negative safe integer');
    }
    micros = toMicros(args.providerCostUsd);
  }
  appendDebit(baseRunsDir, tenantContext, { ...args, providerCostMicros: micros }, marginMultiplier);
  return balanceOf(baseRunsDir, tenantContext);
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
