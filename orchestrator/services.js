'use strict';

// App-composition: binds the api-router's six service ops to the real
// orchestrator modules, every call scoped to the verified tenantContext that
// the router extracts from the JWT (ADR-021 -- never a request parameter).
//
// Run execution (startRun/resumeRun) is fired in the background through an
// injected executor so the HTTP response returns immediately; the wallet/run
// reads (getWallet/getRun/listRuns) are tenant-scoped; money and tenant state
// go through the single storage-factory store (async, integer micro-dollars),
// run snapshots stay on the filesystem.

const fs = require('fs');
const path = require('path');

const { round2, toMicros, fromMicros } = require('./money-math');
const { avgRunCostFromRows, runsRemainingFromMicros } = require('./runs-estimator');
const { readSnapshot } = require('./snapshot');
const { TERMINAL } = require('./states');
const { HttpError } = require('./security/http-error');
const { parseTopUp } = require('./security/topup-parse');
const { buildDebitIdemKey } = require('./debit-key');

const RUN_ID = /^[A-Za-z0-9_-]+$/;

class ServiceError extends HttpError {
  constructor(status, message) {
    super(status, message);
    this.name = 'ServiceError';
  }
}

// Read a run's state preferring the snapshot (written on pause/loopback/final),
// falling back to the cost-report's finalState for a run that completed cleanly
// to OWNER_UAT -- which writes no snapshot. Without this fallback getRun reports
// a healthy finished run as not-found.
function readRunState(dir, runId) {
  const snap = readSnapshot(dir, runId);
  if (snap) return { runId: snap.runId || runId, state: snap.state, reason: snap.reason || null };
  try {
    const report = JSON.parse(fs.readFileSync(path.join(dir, runId, 'cost-report.json'), 'utf8'));
    if (report && report.finalState) {
      return { runId, state: report.finalState, reason: null, totalUsd: report.total_usd };
    }
  } catch { /* no report yet (run still in flight) */ }
  return null;
}

function resumeRefusal(dir, runId) {
  if (typeof runId !== 'string' || !RUN_ID.test(runId)) return new ServiceError(404, 'run not found');
  const snap = readSnapshot(dir, runId);
  if (!snap) {
    return readRunState(dir, runId)
      ? new ServiceError(409, 'run is not resumable (no snapshot)')
      : new ServiceError(404, 'run not found');
  }
  if (TERMINAL.has(snap.state)) {
    return new ServiceError(409, 'run is terminal (' + snap.state + ')');
  }
  return null;
}

function createServices({
  runsDir = 'runs',
  logsDir = 'logs',
  config = {},
  adapters = {},
  stripeAdapter = null,
  store = null,
  runExecutor,
  runResumer,
  onBalance = () => {},
  idGen = () => 'run-' + new Date().toISOString().replace(/[:.]/g, '-'),
} = {}) {
  const fleetDefaultRunCost = Number.isFinite(config.fleetDefaultRunCost)
    ? config.fleetDefaultRunCost
    : 0.5;
  const minTopUpUsd = Number.isFinite(config.minTopUpUsd) ? config.minTopUpUsd : 5;
  const maxTopUpUsd = Number.isFinite(config.maxTopUpUsd) ? config.maxTopUpUsd : 500;
  const defaultCapUsd = Number.isFinite(config.defaultCapUsd) ? config.defaultCapUsd : 5;
  const maxRunCapUsd = Number.isFinite(config.maxRunCapUsd) ? config.maxRunCapUsd : 50;
  const requireBalance = config.requireBalance !== false;
  const runStartFeeUsd = Number.isFinite(config.runStartFeeUsd) && config.runStartFeeUsd >= 0
    ? config.runStartFeeUsd
    : 0.5;
  const runStartMargin = config.walletConfig && Number.isFinite(config.walletConfig.marginMultiplier)
    && config.walletConfig.marginMultiplier >= 1
    ? config.walletConfig.marginMultiplier
    : 1;
  const returnBaseUrl = String(config.returnBaseUrl || 'https://api.greensidegaming.org').replace(/\/+$/, '');

  function requireStore() {
    if (!store) throw new ServiceError(503, 'storage is not available');
    return store;
  }

  async function getWallet(tenantContext) {
    const s = requireStore();
    const [balanceMicros, rows] = await Promise.all([
      s.ledger.balanceOf(tenantContext),
      s.ledger.readLedger(tenantContext),
    ]);
    const balanceUsd = round2(Number(fromMicros(balanceMicros)));
    const avgRunCostUsd = avgRunCostFromRows(rows, fleetDefaultRunCost);
    try {
      onBalance(tenantContext.tenantId, balanceUsd);
    } catch {
      // alerting must never break a wallet read
    }
    return {
      balanceUsd,
      avgRunCostUsd,
      runsRemaining: runsRemainingFromMicros(balanceMicros, avgRunCostUsd),
    };
  }

  // The wallet is credited solely by the verified Stripe webhook (ADR-022),
  // never here. This op links (or creates) the tenant's Stripe customer and opens
  // a Checkout Session; payment_intent.succeeded then credits the wallet. The
  // client idempotency key is reused on retry so a retry returns the same Session.
  async function createTopUp(tenantContext, body) {
    const { cents, idempotencyKey } = parseTopUp(body, { minTopUpUsd, maxTopUpUsd });
    if (!stripeAdapter || !store) {
      throw new ServiceError(503, 'top-ups are not available');
    }
    const tenantId = tenantContext.tenantId;
    let session;
    try {
      let customerId = await store.tenants.customerIdFor(tenantContext);
      if (!customerId) {
        const customer = await stripeAdapter.createCustomer({ tenantId, idemKey: 'cust:' + tenantId });
        customerId = customer.id;
        await store.tenants.upsertStripeCustomer(tenantContext, customerId);
      }
      session = await stripeAdapter.createTopUpCheckoutSession({
        tenantId,
        customerId,
        cents,
        successUrl: returnBaseUrl + '/topup/success?session_id={CHECKOUT_SESSION_ID}',
        cancelUrl: returnBaseUrl + '/topup/cancel',
        idemKey: 'topup:' + tenantId + ':' + cents + ':' + idempotencyKey,
      });
    } catch (err) {
      console.error('[AAL] top-up checkout failed for ' + tenantId + ': ' + (err && err.message));
      throw new ServiceError(502, 'could not start checkout');
    }
    if (!session || typeof session.url !== 'string' || session.url.length === 0) {
      throw new ServiceError(502, 'could not start checkout');
    }
    return { ok: true, url: session.url, checkoutUrl: session.url, sessionId: session.id };
  }

  function listRuns(tenantContext) {
    const dir = path.join(runsDir, tenantContext.tenantId);
    if (!fs.existsSync(dir)) return { runs: [] };
    const runs = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => readRunState(dir, d.name) || { runId: d.name, state: null, reason: null });
    return { runs };
  }

  function getRun(tenantContext, runId) {
    if (typeof runId !== 'string' || !RUN_ID.test(runId)) return { runId, state: null, found: false };
    const dir = path.join(runsDir, tenantContext.tenantId);
    const run = readRunState(dir, runId);
    if (!run) return { runId, state: null, found: false };
    return { ...run, found: true };
  }

  async function startRun(tenantContext, { prompt, capUsd } = {}) {
    if (typeof runExecutor !== 'function') {
      throw new Error('runExecutor is required to start a run');
    }
    if (prompt !== undefined && prompt !== null && (typeof prompt !== 'string' || prompt.length > 20000)) {
      throw new ServiceError(400, 'prompt must be a string of at most 20000 characters');
    }
    if (capUsd !== undefined && capUsd !== null &&
        (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > maxRunCapUsd)) {
      throw new ServiceError(400, 'capUsd must be a number > 0 and <= ' + maxRunCapUsd);
    }
    const cap = Number.isFinite(capUsd) ? capUsd : defaultCapUsd;
    if (requireBalance && !(await requireStore().ledger.hasSufficientBalance(tenantContext, toMicros(cap)))) {
      throw new ServiceError(402, 'insufficient wallet balance to hold the run cap');
    }
    const runId = idGen();
    if (requireBalance && runStartFeeUsd > 0) {
      try {
        await requireStore().ledger.debitWallet(tenantContext, {
          idemKey: buildDebitIdemKey({ runId, phase: 'run-start', ordinal: 1 }),
          provider: 'run-start',
          model: null,
          tokensIn: 0,
          tokensOut: 0,
          providerCostMicros: toMicros(runStartFeeUsd),
          marginMultiplier: runStartMargin,
          runId,
        });
      } catch (err) {
        if (err && err.code === 'INSUFFICIENT_BALANCE') throw new ServiceError(402, 'insufficient balance');
        throw err;
      }
    }
    Promise.resolve()
      .then(() => runExecutor({
        runId,
        capUsd: cap,
        adapters,
        runsDir,
        logsDir,
        tenantContext,
        walletConfig: config.walletConfig || null,
        store,
        prompt,
      }))
      .catch(err => { console.error('[AAL] run ' + runId + ' failed: ' + err.message); });
    return { runId, capUsd: cap, state: 'INPUT_RUNNING' };
  }

  function resumeRun(tenantContext, runId) {
    if (typeof runResumer !== 'function') {
      throw new Error('runResumer is required to resume a run');
    }
    const refusal = resumeRefusal(path.join(runsDir, tenantContext.tenantId), runId);
    if (refusal) throw refusal;
    Promise.resolve()
      .then(() => runResumer({ runId, newCapUsd: defaultCapUsd, adapters, runsDir, logsDir, tenantContext, store }))
      .catch(err => { console.error('[AAL] resume ' + runId + ' failed: ' + err.message); });
    return { runId, resuming: true };
  }

  return { getWallet, createTopUp, listRuns, getRun, startRun, resumeRun };
}

module.exports = { createServices, ServiceError };
