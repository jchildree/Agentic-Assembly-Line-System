'use strict';

// ADR-022 Metered Reseller Billing -- Phase 10 Task 3b.
// "Runs remaining" is NOT a stored counter; it is a DERIVED estimate:
// floor(wallet_balance / avg_run_cost). avg_run_cost is the mean cost of this
// tenant's completed runs and self-corrects as run history grows. A brand-new
// tenant with no attributable run history falls back to a fleet-default seed.
// The pure *FromRows / *FromMicros helpers take rows and a micro balance read
// from the store; the legacy (baseRunsDir, ...) wrappers serve flat-file callers.

const { balanceOfMicros } = require('./wallet');
const { readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber, toMicros, MICROS_PER_USD } = require('./money-math');
const { markedUpMicrosOf } = require('./ledger-micros');

function avgRunCostFromRows(rows, fleetDefaultRunCost) {
  if (!isFiniteNumber(fleetDefaultRunCost) || fleetDefaultRunCost < 0) {
    throw new Error('fleetDefaultRunCost must be a finite number >= 0');
  }

  // Group attributable debit rows by run_id; each group's cost is the sum of
  // its marked-up micros. A debit without a run_id is not attributable to a
  // completed run and is excluded.
  const perRunCost = new Map();
  for (const row of rows) {
    if (!row || row.kind !== 'debit') continue;
    const runId = row.run_id;
    if (typeof runId !== 'string' || runId.length === 0) continue;
    const prior = perRunCost.get(runId) || 0;
    perRunCost.set(runId, prior + markedUpMicrosOf(row));
  }

  // No attributable runs -- seed with the fleet default for a new tenant.
  if (perRunCost.size === 0) {
    return round2(fleetDefaultRunCost);
  }

  let total = 0;
  for (const cost of perRunCost.values()) {
    total += cost;
  }
  return round2(total / perRunCost.size / MICROS_PER_USD);
}

function runsRemainingFromMicros(balanceMicros, avgRunCostUsd) {
  const avgMicros = toMicros(avgRunCostUsd);
  // Guard divide-by-zero: cannot estimate runs when the average cost is zero.
  if (avgMicros <= 0) return 0;
  if (balanceMicros <= 0) return 0;
  return Math.floor(balanceMicros / avgMicros);
}

function avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  return avgRunCostFromRows(readTenantLedger(baseRunsDir, tenantContext), fleetDefaultRunCost);
}

function runsRemaining(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  return runsRemainingFromMicros(
    balanceOfMicros(baseRunsDir, tenantContext),
    avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost)
  );
}

module.exports = {
  avgRunCost,
  runsRemaining,
  avgRunCostFromRows,
  runsRemainingFromMicros,
};
