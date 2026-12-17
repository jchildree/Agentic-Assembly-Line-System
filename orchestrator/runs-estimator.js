'use strict';

// ADR-022 Metered Reseller Billing -- Phase 10 Task 3b.
// "Runs remaining" is NOT a stored counter; it is a DERIVED estimate:
// floor(wallet_balance / avg_run_cost). avg_run_cost is the mean cost of this
// tenant's completed runs and self-corrects as run history grows. A brand-new
// tenant with no attributable run history falls back to a fleet-default seed.
// Balance and ledger reads are delegated to wallet.js / tenant-ledger.js -- this
// module never recomputes balance or reads JSONL directly.

const { balanceOf } = require('./wallet');
const { readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber, MICROS_PER_USD } = require('./money-math');
const { markedUpMicrosOf } = require('./ledger-micros');

function avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  if (!isFiniteNumber(fleetDefaultRunCost) || fleetDefaultRunCost < 0) {
    throw new Error('fleetDefaultRunCost must be a finite number >= 0');
  }

  const rows = readTenantLedger(baseRunsDir, tenantContext);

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

function runsRemaining(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  const balance = balanceOf(baseRunsDir, tenantContext);
  const avg = avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost);

  // Guard divide-by-zero: cannot estimate runs when the average cost is zero.
  if (avg <= 0) return 0;
  if (balance <= 0) return 0;

  return Math.floor(balance / avg);
}

module.exports = {
  avgRunCost,
  runsRemaining,
};
