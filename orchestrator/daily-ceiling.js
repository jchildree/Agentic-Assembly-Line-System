'use strict';

// ADR-022/ADR-023 Per-Tenant Daily Spend Ceiling -- Phase 10.
// The THIRD independent spend ceiling (alongside the per-run cost cap in
// cap-guard.js and the gateway key budget). spentToday() sums a tenant's debits
// for the current UTC calendar day from the unified tenant ledger;
// evaluateDailyCeiling() is a pure decision over those numbers. Time is injected
// (nowIso) -- this module never reads the system clock, keeping it deterministic.

const { readTenantLedger } = require('./tenant-ledger');

// Round money to cents to avoid floating-point drift on compare/return.
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

// Same UTC calendar day == matching YYYY-MM-DD prefix (first 10 chars).
function utcDay(iso) {
  return iso.slice(0, 10);
}

// Sum marked_up_price_usd over this tenant's DEBIT rows whose timestamp falls on
// the same UTC day as nowIso. Credits, rows without a string timestamp, and
// non-numeric prices are ignored / treated as 0.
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
    total += Number(row.marked_up_price_usd) || 0;
  }

  return round2(total);
}

// Pure decision: would a prospective spend push the tenant over its daily
// ceiling? projected == ceiling proceeds; both sides are rounded to cents so a
// float-drift boundary case does not spuriously block.
function evaluateDailyCeiling({ dailyCeilingUsd, spentTodayUsd, prospectiveUsd } = {}) {
  if (!isFiniteNumber(dailyCeilingUsd) || dailyCeilingUsd <= 0) {
    throw new Error('dailyCeilingUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(spentTodayUsd) || spentTodayUsd < 0) {
    throw new Error('spentTodayUsd must be a finite number >= 0');
  }
  if (!isFiniteNumber(prospectiveUsd) || prospectiveUsd < 0) {
    throw new Error('prospectiveUsd must be a finite number >= 0');
  }

  const projected = spentTodayUsd + prospectiveUsd;
  const proceed = round2(projected) <= round2(dailyCeilingUsd);

  return {
    proceed,
    projectedUsd: round2(projected),
    ceilingUsd: round2(dailyCeilingUsd),
    remainingUsd: round2(dailyCeilingUsd - spentTodayUsd),
    shortfallUsd: proceed ? 0 : round2(projected - dailyCeilingUsd),
    reason: proceed ? 'within_daily_ceiling' : 'daily_ceiling_exceeded',
  };
}

module.exports = { spentToday, evaluateDailyCeiling };
