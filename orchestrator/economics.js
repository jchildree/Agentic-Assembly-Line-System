'use strict';

// ADR-022 economic invariants in the integer micro-dollar domain. Pure functions
// over injected integers; no config, no clock. activeUsers is a count and
// targetMargin is a positive fraction.

const { isMicros } = require('./money-math');

const nonNegMicros = v => isMicros(v) && v >= 0;

// Float noise in (infra / users) / margin must not push an exact boundary up a micro.
function ceilMicros(x) {
  return Math.ceil(Number(x.toFixed(6)));
}

function subPriceFloorMicros({ monthlyInfraTotalMicros, activeUsers, targetMargin } = {}) {
  if (!nonNegMicros(monthlyInfraTotalMicros)) {
    throw new Error('monthlyInfraTotalMicros must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(activeUsers) || activeUsers <= 0) {
    throw new Error('activeUsers must be a positive safe integer');
  }
  if (typeof targetMargin !== 'number' || !Number.isFinite(targetMargin) || targetMargin <= 0) {
    throw new Error('targetMargin must be a finite number > 0');
  }
  return ceilMicros((monthlyInfraTotalMicros / activeUsers) / targetMargin);
}

function meetsSubPriceFloor(subPriceMicros, floorArgs) {
  if (!nonNegMicros(subPriceMicros)) {
    throw new Error('subPriceMicros must be a non-negative safe integer');
  }
  return subPriceMicros >= subPriceFloorMicros(floorArgs);
}

// Worst case: every included run hits the max cap. Strict > 0: break-even is not a positive margin.
function includedQuotaGuardHolds({ subPriceMicros, includedRuns, maxRunCostMicros, infraPerUserMicros } = {}) {
  if (!nonNegMicros(subPriceMicros)) throw new Error('subPriceMicros must be a non-negative safe integer');
  if (!Number.isSafeInteger(includedRuns) || includedRuns < 0) throw new Error('includedRuns must be a non-negative safe integer');
  if (!nonNegMicros(maxRunCostMicros)) throw new Error('maxRunCostMicros must be a non-negative safe integer');
  if (!nonNegMicros(infraPerUserMicros)) throw new Error('infraPerUserMicros must be a non-negative safe integer');
  const quota = includedRuns * maxRunCostMicros;
  if (!Number.isSafeInteger(quota)) throw new Error('included quota overflows safe integer micros');
  return subPriceMicros - quota - infraPerUserMicros > 0;
}

module.exports = { subPriceFloorMicros, meetsSubPriceFloor, includedQuotaGuardHolds };
