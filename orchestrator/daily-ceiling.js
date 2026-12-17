'use strict';

// ADR-022/ADR-023 Per-Tenant Daily Spend Ceiling. The THIRD independent spend ceiling.
// spentToday() sums a tenant's marked-up debits for the current UTC day in integer
// micros; evaluateDailyCeiling() is a pure decision. Time is injected (nowIso).
// Callers pass prospectiveMicros already marked up with applyMargin, because spent
// is marked-up spend.

const { readTenantLedger } = require('./tenant-ledger');
const { isMicros } = require('./money-math');
const { markedUpMicrosOf } = require('./ledger-micros');

const nonNegMicros = v => isMicros(v) && v >= 0;

function utcDay(iso) {
  return iso.slice(0, 10);
}

function spentToday(baseRunsDir, tenantContext, nowIso) {
  if (typeof nowIso !== 'string' || nowIso.length === 0) {
    throw new Error('nowIso is required (non-empty ISO 8601 string)');
  }

  const today = utcDay(nowIso);
  const rows = readTenantLedger(baseRunsDir, tenantContext);

  let total = 0;
  for (const row of rows) {
    if (!row || row.kind !== 'debit') continue;
    if (typeof row.timestamp !== 'string') continue;
    if (utcDay(row.timestamp) !== today) continue;
    total += markedUpMicrosOf(row);
  }
  return total;
}

function evaluateDailyCeiling({ dailyCeilingMicros, spentTodayMicros, prospectiveMicros } = {}) {
  if (!isMicros(dailyCeilingMicros) || dailyCeilingMicros <= 0) {
    throw new Error('dailyCeilingMicros must be a positive safe integer');
  }
  if (!nonNegMicros(spentTodayMicros)) {
    throw new Error('spentTodayMicros must be a non-negative safe integer');
  }
  if (!nonNegMicros(prospectiveMicros)) {
    throw new Error('prospectiveMicros must be a non-negative safe integer');
  }

  const projected = spentTodayMicros + prospectiveMicros;
  const proceed = projected <= dailyCeilingMicros;

  return {
    proceed,
    projectedMicros: projected,
    ceilingMicros: dailyCeilingMicros,
    remainingMicros: dailyCeilingMicros - spentTodayMicros,
    shortfallMicros: proceed ? 0 : projected - dailyCeilingMicros,
    reason: proceed ? 'within_daily_ceiling' : 'daily_ceiling_exceeded',
  };
}

module.exports = { spentToday, evaluateDailyCeiling };
