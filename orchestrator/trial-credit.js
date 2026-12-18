'use strict';

// ADR-022/Q14 trial credit. Anti-Sybil by construction: the grant credits the
// wallet with a deterministic per-tenant idem key, so a replay (re-running the
// signup flow) credits zero. Eligibility is fail-closed. Reads and writes go
// through the single storage-factory store.

const { toMicros } = require('./money-math');

function trialIdemKey(tenantId) {
  return 'trial:' + tenantId;
}

async function hasPriorTrial(store, tenantContext) {
  const rows = await store.ledger.readLedger(tenantContext);
  return rows.some(row => row && row.idem_key === trialIdemKey(tenantContext.tenantId));
}

async function evaluateTrialEligibility(store, tenantContext, { googleVerified, cardValidated } = {}) {
  if (googleVerified !== true) return { eligible: false, reason: 'google_unverified' };
  if (cardValidated !== true) return { eligible: false, reason: 'card_unvalidated' };
  if (await hasPriorTrial(store, tenantContext)) return { eligible: false, reason: 'trial_already_granted' };
  return { eligible: true, reason: 'eligible' };
}

// The ledger no-ops a duplicate idem key, so a second grant adds nothing.
async function grantTrialCredit(store, tenantContext, { trialUsd } = {}) {
  // Validate at this boundary so a caller that omits trialUsd gets an accurate
  // error here rather than a generic 'amountMicros' throw from the store.
  if (typeof trialUsd !== 'number' || !Number.isFinite(trialUsd) || trialUsd <= 0) {
    throw new Error('trialUsd must be a finite number > 0');
  }
  return store.ledger.creditWallet(tenantContext, {
    amountMicros: toMicros(trialUsd),
    stripeRef: null,
    idemKey: trialIdemKey(tenantContext.tenantId),
  });
}

module.exports = { evaluateTrialEligibility, grantTrialCredit };
