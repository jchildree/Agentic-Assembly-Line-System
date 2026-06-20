'use strict';

// ADR-022 economic invariants -- Phase 10 (criterion C10-06).
// Pure functions over INJECTED numbers; never read config or a clock. The real
// tier prices / infra figures are unset (plan "Numbers To Set Before Launch"),
// so these gate whatever values launch picks rather than hard-code them.

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Below this monthly sub price every new user loses money: infra scales WITH
// growth instead of being covered by it. targetMargin is a fraction in (0,1].
function subPriceFloor({ monthlyInfraTotal, activeUsers, targetMargin } = {}) {
  if (!isFiniteNumber(monthlyInfraTotal) || monthlyInfraTotal < 0) {
    throw new Error('monthlyInfraTotal must be a finite number >= 0');
  }
  if (!isFiniteNumber(activeUsers) || activeUsers <= 0) {
    throw new Error('activeUsers must be a finite number > 0');
  }
  if (!isFiniteNumber(targetMargin) || targetMargin <= 0) {
    throw new Error('targetMargin must be a finite number > 0');
  }
  return round2((monthlyInfraTotal / activeUsers) / targetMargin);
}

function meetsSubPriceFloor(subPrice, floorArgs) {
  if (!isFiniteNumber(subPrice) || subPrice < 0) {
    throw new Error('subPrice must be a finite number >= 0');
  }
  return round2(subPrice) >= subPriceFloor(floorArgs);
}

// Worst case: every included run hits the max cap. The sub price must still clear
// that plus the user's infra share, or the included quota is sold at a loss.
// Strict > 0: break-even is not a positive margin.
function includedQuotaGuardHolds({ subPrice, includedRuns, maxRunCostUsd, infraPerUser } = {}) {
  for (const [name, v] of [
    ['subPrice', subPrice],
    ['includedRuns', includedRuns],
    ['maxRunCostUsd', maxRunCostUsd],
    ['infraPerUser', infraPerUser],
  ]) {
    if (!isFiniteNumber(v) || v < 0) {
      throw new Error(name + ' must be a finite number >= 0');
    }
  }
  const residual = subPrice - includedRuns * maxRunCostUsd - infraPerUser;
  return round2(residual) > 0;
}

module.exports = { subPriceFloor, meetsSubPriceFloor, includedQuotaGuardHolds };
