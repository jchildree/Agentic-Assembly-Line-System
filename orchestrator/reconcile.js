'use strict';

// ADR-022 fleet-wide cost reconciliation -- Phase 10 (criterion C10-07).
// Sums each provider's metered provider_cost_usd across the ledger and compares
// it to the provider's actual invoice. This is where the 15/35/50 expected-mix
// is validated against reality (plan "Wallet Ledger Shape"). Pure: operates on
// supplied rows + an invoice map, reads no files.

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function reconcileByProvider(ledgerRows, providerInvoices = {}, { toleranceUsd = 0.01 } = {}) {
  if (!Array.isArray(ledgerRows)) {
    throw new Error('ledgerRows must be an array');
  }

  const ledgerByProvider = new Map();
  for (const row of ledgerRows) {
    if (!row || row.kind !== 'debit' || typeof row.provider !== 'string') continue;
    const prev = ledgerByProvider.get(row.provider) || 0;
    ledgerByProvider.set(row.provider, prev + (Number(row.provider_cost_usd) || 0));
  }

  const providers = new Set([
    ...ledgerByProvider.keys(),
    ...Object.keys(providerInvoices),
  ]);

  const out = [];
  for (const provider of providers) {
    const ledgerTotal = round2(ledgerByProvider.get(provider) || 0);
    const invoiceTotal = round2(Number(providerInvoices[provider]) || 0);
    const delta = round2(ledgerTotal - invoiceTotal);
    out.push({
      provider,
      ledgerTotal,
      invoiceTotal,
      delta,
      reconciled: Math.abs(delta) <= toleranceUsd,
    });
  }
  return out;
}

module.exports = { reconcileByProvider };
