'use strict';

// ADR-022 fleet-wide cost reconciliation (criterion C10-07). Sums each provider's
// metered provider cost (integer micros) and compares it to the provider invoice.
// Invoices are owner-entered USD at this boundary and converted once here. Pure:
// operates on supplied rows + an invoice map, reads no files.

const { MICROS_PER_USD, toMicros } = require('./money-math');
const { providerCostMicrosOf } = require('./ledger-micros');

const usdView = micros => micros / MICROS_PER_USD;

function reconcileByProvider(ledgerRows, providerInvoices = {}, { toleranceUsd = 0.01 } = {}) {
  if (!Array.isArray(ledgerRows)) {
    throw new Error('ledgerRows must be an array');
  }

  const ledgerByProvider = new Map();
  for (const row of ledgerRows) {
    if (!row || row.kind !== 'debit' || typeof row.provider !== 'string') continue;
    const prev = ledgerByProvider.get(row.provider) || 0;
    ledgerByProvider.set(row.provider, prev + providerCostMicrosOf(row));
  }

  const providers = new Set([
    ...ledgerByProvider.keys(),
    ...Object.keys(providerInvoices),
  ]);

  const toleranceMicros = toMicros(toleranceUsd);
  const out = [];
  for (const provider of providers) {
    const ledgerMicros = ledgerByProvider.get(provider) || 0;
    const invoiceMicros = toMicros(Number(providerInvoices[provider]) || 0);
    const deltaMicros = ledgerMicros - invoiceMicros;
    out.push({
      provider,
      ledgerMicros,
      invoiceMicros,
      deltaMicros,
      ledgerTotal: usdView(ledgerMicros),
      invoiceTotal: usdView(invoiceMicros),
      delta: usdView(deltaMicros),
      reconciled: Math.abs(deltaMicros) <= toleranceMicros,
    });
  }
  return out;
}

module.exports = { reconcileByProvider };
