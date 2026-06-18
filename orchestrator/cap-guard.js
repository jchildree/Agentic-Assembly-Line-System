'use strict';

// ADR-022 Cost-Cap Guard -- Phase 10 Task 5a.
// Pure decision logic for the per-run cost cap. A run executes phases in order
// (Input -> Build -> QA -> UAT), each costing money. BEFORE starting each phase,
// if spent_so_far + next_phase_estimate would exceed the run's cap, the run must
// PAUSE at the phase boundary (never mid-phase) so it can checkpoint and resume
// after a top-up. This module is pure: no orchestrator wiring, no file I/O, no
// persistence -- those are a later integration step.

// Round money to cents to avoid floating-point drift on compare/return.
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

// Estimate the cost of the next phase from this phase's history across prior
// runs. A finite number >= 0 is a valid sample; anything else is ignored. With
// no valid samples (empty, null/undefined, or all invalid) we seed with the
// fleet default.
function phaseCostEstimate(samples, fleetDefaultUsd) {
  if (!isFiniteNumber(fleetDefaultUsd) || fleetDefaultUsd < 0) {
    throw new Error('fleetDefaultUsd must be a finite number >= 0');
  }

  const valid = Array.isArray(samples)
    ? samples.filter(s => isFiniteNumber(s) && s >= 0)
    : [];

  if (valid.length === 0) {
    return round2(fleetDefaultUsd);
  }

  let total = 0;
  for (const s of valid) {
    total += s;
  }
  return round2(total / valid.length);
}

// Decide, at a phase boundary, whether the run may proceed into the next phase
// or must pause. projected == cap is allowed (proceeds); both sides are rounded
// to cents so a float-drift boundary case does not spuriously pause the run.
function evaluateCapBoundary({ capUsd, spentSoFarUsd, nextPhaseEstimateUsd } = {}) {
  if (!isFiniteNumber(capUsd) || capUsd <= 0) {
    throw new Error('capUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(spentSoFarUsd) || spentSoFarUsd < 0) {
    throw new Error('spentSoFarUsd must be a finite number >= 0');
  }
  if (!isFiniteNumber(nextPhaseEstimateUsd) || nextPhaseEstimateUsd < 0) {
    throw new Error('nextPhaseEstimateUsd must be a finite number >= 0');
  }

  const projected = spentSoFarUsd + nextPhaseEstimateUsd;
  const proceed = round2(projected) <= round2(capUsd);

  return {
    proceed,
    projectedUsd: round2(projected),
    capUsd: round2(capUsd),
    remainingUsd: round2(capUsd - spentSoFarUsd),
    shortfallUsd: proceed ? 0 : round2(projected - capUsd),
    reason: proceed ? 'within_cap' : 'cap_would_exceed',
  };
}

module.exports = { phaseCostEstimate, evaluateCapBoundary };
