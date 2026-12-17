'use strict';

// ADR-022/Q14 trial credit. Anti-Sybil by construction: the grant credits the
// wallet with a deterministic per-tenant idem key, so a replay (re-running the
// signup flow) credits zero. Eligibility is fail-closed.

const { creditWallet } = require('./wallet');
const { toMicros } = require('./money-math');
const { readTenantLedger } = require('./tenant-ledger');

function trialIdemKey(tenantId) {
  return 'trial:' + tenantId;
}

function hasPriorTrial(baseRunsDir, tenantContext) {
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  return rows.some(row => row && row.idem_key === trialIdemKey(tenantContext.tenantId));
}

function evaluateTrialEligibility(baseRunsDir, tenantContext, { googleVerified, cardValidated } = {}) {
  if (googleVerified !== true) return { eligible: false, reason: 'google_unverified' };
  if (cardValidated !== true) return { eligible: false, reason: 'card_unvalidated' };
  if (hasPriorTrial(baseRunsDir, tenantContext)) return { eligible: false, reason: 'trial_already_granted' };
  return { eligible: true, reason: 'eligible' };
}

// Idempotent grant: creditWallet no-ops a duplicate idem key (ADR-022), so a
// second call for the same tenant adds nothing.
function grantTrialCredit(baseRunsDir, tenantContext, { trialUsd } = {}) {
  // Validate at this boundary so a caller that omits trialUsd gets an accurate
  // error here rather than a generic 'amountMicros' throw from the wallet layer.
  if (typeof trialUsd !== 'number' || !Number.isFinite(trialUsd) || trialUsd <= 0) {
    throw new Error('trialUsd must be a finite number > 0');
  }
  return creditWallet(baseRunsDir, tenantContext, {
    amountMicros: toMicros(trialUsd),
    stripeRef: null,
    idemKey: trialIdemKey(tenantContext.tenantId),
  });
}

module.exports = { evaluateTrialEligibility, grantTrialCredit };
