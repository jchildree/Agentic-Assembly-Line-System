'use strict';

// App-composition: binds the api-router's six service ops to the real
// orchestrator modules, every call scoped to the verified tenantContext that
// the router extracts from the JWT (ADR-021 -- never a request parameter).
//
// Run execution (startRun/resumeRun) is fired in the background through an
// injected executor so the HTTP response returns immediately; the wallet/run
// reads (getWallet/getRun/listRuns/createTopUp) are synchronous over the
// tenant-scoped ledger and filesystem.

const fs = require('fs');
const path = require('path');

const { balanceOf } = require('./wallet');
const { runsRemaining, avgRunCost } = require('./runs-estimator');
const { readSnapshot } = require('./snapshot');

function scopedRunsDir(baseRunsDir, tenantId) {
  return path.join(baseRunsDir, tenantId);
}

function createServices({
  runsDir = 'runs',
  config = {},
  adapters = {},
  stripeAdapter = null,
  tenantStore = null,
  runExecutor,
  runResumer,
  idGen = () => 'run-' + new Date().toISOString().replace(/[:.]/g, '-'),
} = {}) {
  const fleetDefaultRunCost = Number.isFinite(config.fleetDefaultRunCost)
    ? config.fleetDefaultRunCost
    : 0.5;
  const minTopUpUsd = Number.isFinite(config.minTopUpUsd) ? config.minTopUpUsd : 5;
  const defaultCapUsd = Number.isFinite(config.defaultCapUsd) ? config.defaultCapUsd : 5;
  const stripeTestPaymentMethod = config.stripeTestPaymentMethod || 'pm_card_visa';

  function getWallet(tenantContext) {
    const balanceUsd = balanceOf(runsDir, tenantContext);
    return {
      balanceUsd,
      avgRunCostUsd: avgRunCost(runsDir, tenantContext, fleetDefaultRunCost),
      runsRemaining: runsRemaining(runsDir, tenantContext, fleetDefaultRunCost),
    };
  }

  // The web client posts only { amountUsd }; the wallet is credited solely by
  // the verified Stripe webhook (ADR-022), never here. This op creates the
  // PaymentIntent whose payment_intent.succeeded webhook does the crediting.
  function createTopUp(tenantContext, { amountUsd } = {}) {
    if (!Number.isFinite(amountUsd) || amountUsd < minTopUpUsd) {
      throw new Error('amountUsd must be a number >= the minimum top-up ($' + minTopUpUsd + ')');
    }
    if (!stripeAdapter || !tenantStore) {
      throw new Error('top-up requires a Stripe adapter and tenant store at composition');
    }
    const customerId = tenantStore.customerIdFor
      ? tenantStore.customerIdFor(tenantContext.tenantId)
      : null;
    if (!customerId) {
      throw new Error('no Stripe customer mapped for tenant (link the customer first)');
    }
    const idemKey = 'topup:' + tenantContext.tenantId + ':' + amountUsd + ':' + idGen();
    return stripeAdapter.createTopUp({
      customerId,
      amountUsd,
      paymentMethodId: stripeTestPaymentMethod,
      idemKey,
    });
  }

  function listRuns(tenantContext) {
    const dir = scopedRunsDir(runsDir, tenantContext.tenantId);
    if (!fs.existsSync(dir)) return { runs: [] };
    const runs = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => {
        const snap = readSnapshot(dir, d.name);
        return snap ? { runId: snap.runId, state: snap.state, reason: snap.reason || null }
          : { runId: d.name, state: null, reason: null };
      });
    return { runs };
  }

  function getRun(tenantContext, runId) {
    const dir = scopedRunsDir(runsDir, tenantContext.tenantId);
    const snap = readSnapshot(dir, runId);
    if (!snap) return { runId, state: null, found: false };
    return { ...snap, found: true };
  }

  function startRun(tenantContext, { prompt, capUsd } = {}) {
    if (typeof runExecutor !== 'function') {
      throw new Error('runExecutor is required to start a run');
    }
    const runId = idGen();
    const cap = Number.isFinite(capUsd) ? capUsd : defaultCapUsd;
    const dir = scopedRunsDir(runsDir, tenantContext.tenantId);
    Promise.resolve()
      .then(() => runExecutor({
        runId,
        capUsd: cap,
        adapters,
        runsDir: dir,
        tenantContext,
        walletConfig: config.walletConfig || null,
        prompt,
      }))
      .catch(err => { console.error('[AAL] run ' + runId + ' failed: ' + err.message); });
    return { runId, capUsd: cap, state: 'INPUT_RUNNING' };
  }

  function resumeRun(tenantContext, runId) {
    if (typeof runResumer !== 'function') {
      throw new Error('runResumer is required to resume a run');
    }
    const dir = scopedRunsDir(runsDir, tenantContext.tenantId);
    Promise.resolve()
      .then(() => runResumer({ runId, newCapUsd: defaultCapUsd, adapters, runsDir: dir, tenantContext }))
      .catch(err => { console.error('[AAL] resume ' + runId + ' failed: ' + err.message); });
    return { runId, resuming: true };
  }

  return { getWallet, createTopUp, listRuns, getRun, startRun, resumeRun };
}

module.exports = { createServices };
