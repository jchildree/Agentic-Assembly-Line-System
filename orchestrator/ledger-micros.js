'use strict';

// Read-side helpers for tenant ledger rows. Rows written before the micro-dollar
// migration carry *_usd floats; later rows carry *_micros integers.

const { toMicros } = require('./money-math');

function microsField(row, microsKeys, usdKey) {
  for (const k of microsKeys) {
    if (Number.isSafeInteger(row[k])) return row[k];
  }
  if (row[usdKey] !== undefined) return toMicros(Number(row[usdKey]) || 0);
  return 0;
}

const amountMicrosOf = row => microsField(row, ['amount_micros'], 'amount_usd');
const providerCostMicrosOf = row => microsField(row, ['provider_cost_micros'], 'provider_cost_usd');
const markedUpMicrosOf = row => microsField(row, ['marked_up_price_micros', 'marked_up_micros'], 'marked_up_price_usd');

module.exports = { amountMicrosOf, providerCostMicrosOf, markedUpMicrosOf };
