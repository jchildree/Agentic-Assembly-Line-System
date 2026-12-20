'use strict';

// ADR-022 Cost-Cap Guard. Pure decision logic in integer micro-dollars. A run pauses
// at a phase boundary (never mid-phase) when spent + next phase estimate would exceed
// the cap. projected == cap proceeds. No wiring, no file I/O.

const { isMicros } = require('./money-math');

const nonNegMicros = v => isMicros(v) && v >= 0;

// A non-negative integer is a valid sample; anything else is ignored. With no valid
// samples the fleet default seeds the estimate.
function phaseCostEstimate(samplesMicros, fleetDefaultMicros) {
  if (!nonNegMicros(fleetDefaultMicros)) {
    throw new Error('fleetDefaultMicros must be a non-negative safe integer');
  }

  const valid = Array.isArray(samplesMicros) ? samplesMicros.filter(nonNegMicros) : [];
  if (valid.length === 0) return fleetDefaultMicros;

  let total = 0;
  for (const s of valid) total += s;
  return Math.round(total / valid.length);
}

function evaluateCapBoundary({ capMicros, spentSoFarMicros, nextPhaseEstimateMicros } = {}) {
  if (!isMicros(capMicros) || capMicros <= 0) {
    throw new Error('capMicros must be a positive safe integer');
  }
  if (!nonNegMicros(spentSoFarMicros)) {
    throw new Error('spentSoFarMicros must be a non-negative safe integer');
  }
  if (!nonNegMicros(nextPhaseEstimateMicros)) {
    throw new Error('nextPhaseEstimateMicros must be a non-negative safe integer');
  }

  const projected = spentSoFarMicros + nextPhaseEstimateMicros;
  const proceed = projected <= capMicros;

  return {
    proceed,
    projectedMicros: projected,
    capMicros,
    remainingMicros: capMicros - spentSoFarMicros,
    shortfallMicros: proceed ? 0 : projected - capMicros,
    reason: proceed ? 'within_cap' : 'cap_would_exceed',
  };
}

module.exports = { phaseCostEstimate, evaluateCapBoundary };
