const path = require('path');
const { advance, STATES, TERMINAL, RUNNING_STATES } = require('./states');
const { CostTracker }  = require('./cost-tracker');
const { toMicros, fromMicros, applyMargin } = require('./money-math');
const { saveFailure, saveCheckpoint, loadSnapshot, markFinalState } = require('./run-recovery');
const { createTelemetry, EVENTS } = require('./telemetry');
const { readAndValidateHandover } = require('./handover-producer');
const { notifyOwner } = require('./notify-owner');
const { cleanupVault } = require('./vault-cleanup');
const { appendLedgerEntry } = require('./ledger');
const { envelopeRoutesToQa } = require('./media-classify');
const { evaluateCapBoundary } = require('./cap-guard');
const { createStore } = require('./storage');
const { buildDebitIdemKey, nextDebitOrdinal, lastDebitOrdinalIfPhase } = require('./debit-key');
const { spentToday, evaluateDailyCeiling } = require('./daily-ceiling');
const { synthesizeBuildIssueHandover } = require('./build-issue-handover');
const { isAuthError } = require('./auth-error');
const { loadSkillsForState } = require('./skill-dispatcher');

// Format USD for owner-facing messages. Sub-cent amounts get 4 decimals so a
// real-but-tiny run cost is not displayed as "$0.00" (Phase 09 / issue #21).
function fmtUsd(n) {
  const x = Number(n);
  const v = Number.isFinite(x) ? x : 0;
  return v !== 0 && Math.abs(v) < 0.01 ? v.toFixed(4) : v.toFixed(2);
}

const ADAPTER_FOR_STATE = {
  INPUT_RUNNING: 'input-ai',
  BUILD_RUNNING: 'build-ai',
  QA_RUNNING:    'qa-ai',
  UAT_RUNNING:   'uat-create'
};

async function executeRun({
  runId, capUsd, adapters, projectSlug = 'default', runsDir: baseRunsDir = 'runs', logsDir = 'logs', resumeFrom = null,
  workDir, autoAcceptPermissions = false, agentSettings = {},
  tenantContext = null, walletConfig = null, now = () => new Date().toISOString(),
  store: injectedStore = null
}) {
  // Run artifacts (snapshots, run-ledger, telemetry, per-agent files) are scoped
  // by tenant here -- the single owner of run-artifact scoping. The wallet /
  // tenant-ledger calls below keep baseRunsDir because those modules scope by
  // tenantContext internally; passing the scoped dir would double-scope them.
  const runsDir = tenantContext && tenantContext.tenantId
    ? path.join(baseRunsDir, tenantContext.tenantId)
    : baseRunsDir;
  const store = injectedStore || await createStore({
    env: { ...process.env, STORAGE_BACKEND: process.env.STORAGE_BACKEND || 'file' },
    runsDir: baseRunsDir,
    tenantStorePath: path.join(baseRunsDir, 'tenant-store.json')
  });
  let firstExecAfterResume = Boolean(resumeFrom);
  const cost = new CostTracker(capUsd);
  if (resumeFrom && resumeFrom.totalCostUsd > 0) cost.addRaw('_preabort', toMicros(resumeFrom.totalCostUsd));
  const telemetry = createTelemetry({ runsDir, logsDir });

  let state        = resumeFrom ? resumeFrom.state : advance(STATES.INIT, 'start');
  let envelopePath = resumeFrom ? resumeFrom.envelopePath : null;

  // Record a terminal ERROR-class abort: persist the failure snapshot AND append
  // the run-outcome cost-ledger row, mirroring the cap-class aborts. Without the
  // ledger row an aborted-on-error run would be missing from the cost ledger even
  // though it spent real money. The ledger stores raw floats, so sub-cent costs
  // are preserved (not rounded to zero).
  function recordAbort(reason, overrides = {}) {
    const report = cost.report();
    saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason, ...overrides });
    appendLedgerEntry(runsDir, { runId, projectSlug, outcome: reason, totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
    return report;
  }

  // Build AI never aborts on error. Convert any Build failure into a RETURNED
  // handover to Input AI and loop back via the existing BUILD_RUNNING+returned
  // transition. The run stays alive, resumable, and carries the issue forward.
  // buildReturnCount is per-process; it resets on resume and only escalates the
  // Owner message -- it never aborts.
  let buildReturnCount = 0;
  function returnBuildIssue(reason, detail) {
    buildReturnCount++;
    try {
      envelopePath = synthesizeBuildIssueHandover({ runsDir, runId, projectSlug, reason, detail });
    } catch (synthErr) {
      console.log('[AAL] BUILD-RETURN-DEGRADED ' + runId + ' (' + reason + '): ' + synthErr.message);
    }
    const report = cost.report();
    saveCheckpoint(runsDir, runId, { state, envelopePath, costReport: report });
    appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'build_returned', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
    telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId: 'build-ai', detail: reason + (detail ? ': ' + detail : ''), recovered: true, returnCount: buildReturnCount });
    const escalate = buildReturnCount >= 3 ? ` (returned ${buildReturnCount} times -- consider revising the requirements)` : '';
    notifyOwner(runsDir, runId, '[build-ai] issue (' + reason + ') -- returned to Input AI; run still active.' + escalate);
    console.log('[AAL] BUILD-RETURN ' + runId + ' (' + reason + ')');
    state = advance(state, 'returned');
  }

  let envelope;
  while (!TERMINAL.has(state) && state !== STATES.OWNER_UAT) {
    if (RUNNING_STATES.has(state)) {
      const agentId = ADAPTER_FOR_STATE[state];
      const adapter = adapters[agentId];
      const isFirstExecAfterResume = firstExecAfterResume;
      firstExecAfterResume = false;
      console.log('[AAL] STATE ' + state);

      if (cost.overCap()) {
        const report = cost.report();
        saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'cap_breach' });
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'cap_breach', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        notifyOwner(runsDir, runId, `Cost cap exceeded ($${fmtUsd(report.total_usd)} >= $${report.cap_usd}). Resume with: node orchestrator/index.js --resume ${runId}`);
        console.log(`[AAL] PAUSED ${runId}`);
        state = advance(state, 'cap');
        break;
      }

      // Predictive cap pause (Phase 10 Task 5, ADR-022): if a per-phase cost
      // estimate is configured and spending it would push the run past the cap,
      // pause at this boundary BEFORE the phase runs -- so the overspend never
      // happens. Reuses the existing snapshot/resume path (advance 'cap'). Only
      // active when an estimate is configured, so runs without per-phase caps
      // keep their prior behavior.
      const phaseEstimateUsd = Number(agentSettings[agentId] && agentSettings[agentId].costCap);
      if (Number.isFinite(phaseEstimateUsd) && phaseEstimateUsd > 0) {
        const decision = evaluateCapBoundary({
          capMicros: toMicros(capUsd),
          spentSoFarMicros: cost.totalMicros(),
          nextPhaseEstimateMicros: toMicros(phaseEstimateUsd)
        });
        if (!decision.proceed) {
          const report = cost.report();
          saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'cap_would_exceed' });
          appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'cap_would_exceed', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
          telemetry.emit(EVENTS.COST_BREACH, runId, { state });
          notifyOwner(runsDir, runId, `Predicted cost cap breach before ${agentId} (projected $${fromMicros(decision.projectedMicros)} > cap $${fromMicros(decision.capMicros)}). Resume with: node orchestrator/index.js --resume ${runId}`);
          console.log(`[AAL] PAUSED ${runId}`);
          state = advance(state, 'cap');
          break;
        }
      }

      // Phase 10 Task 6 (c): per-tenant DAILY spend ceiling -- the third
      // independent backstop (ADR-022). Like the predictive cap, this arms only
      // when a per-phase estimate exists; it sums today's tenant debits and
      // pauses at this boundary BEFORE the phase spends if the projection
      // breaches the ceiling. Reuses the cap pause/resume path.
      if (
        tenantContext &&
        walletConfig &&
        Number.isFinite(walletConfig.dailyCeilingUsd) && walletConfig.dailyCeilingUsd > 0 &&
        Number.isFinite(phaseEstimateUsd) && phaseEstimateUsd > 0
      ) {
        // Spent is marked-up spend, so the prospective phase is marked up with the
        // same applyMargin the debit uses; comparing raw cost would under-count.
        const marginForCeiling = walletConfig.marginMultiplier >= 1 ? walletConfig.marginMultiplier : 1;
        const daily = evaluateDailyCeiling({
          dailyCeilingMicros: toMicros(walletConfig.dailyCeilingUsd),
          spentTodayMicros: spentToday(await store.ledger.readTenantRows(tenantContext), now()),
          prospectiveMicros: applyMargin(toMicros(phaseEstimateUsd), marginForCeiling)
        });
        if (!daily.proceed) {
          const report = cost.report();
          saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'daily_ceiling_exceeded' });
          appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'daily_ceiling_exceeded', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
          telemetry.emit(EVENTS.COST_BREACH, runId, { state });
          notifyOwner(runsDir, runId, `Daily spend ceiling would be exceeded before ${agentId} (projected $${daily.projectedUsd} > ceiling $${daily.ceilingUsd}). Resume with: node orchestrator/index.js --resume ${runId}`);
          console.log(`[AAL] PAUSED ${runId}`);
          state = advance(state, 'cap');
          break;
        }
      }

      process.env.AAL_AGENT_ID = agentId;
      let result;
      let adapterErr = null;
      try {
        const skillsRoot = path.join(process.cwd(), '.claude', 'skills');
        const skillContext = loadSkillsForState(state, skillsRoot);
        result = await adapter.runAgent({ handoverFilePath: envelopePath, runId, agentId, projectSlug, runsDir, logsDir, workDir, autoAcceptPermissions, agentCfg: agentSettings[agentId] || {}, skillContext });
      } catch (err) {
        adapterErr = err;
      } finally {
        delete process.env.AAL_AGENT_ID;
      }

      if (adapterErr) {
        // Genuine provider auth failure: pause the run resumably and tell the
        // Owner to re-authenticate (relogin), then resume. This fires only for a
        // real auth error -- everything else is a neutral adapter_failed, so a
        // non-auth Build failure still loops back to Input AI (issue #32).
        if (isAuthError(adapterErr)) {
          recordAbort('auth_error');
          telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: adapterErr.message, authError: true });
          notifyOwner(runsDir, runId,
            `[${agentId}] provider authentication failed -- run paused. Re-authenticate, then resume.\n`
            + `  Build AI (Claude): run 'claude login', or set ANTHROPIC_API_KEY.\n`
            + `  Input AI (Gemini): set GEMINI_API_KEY.  QA AI (OpenAI): set OPENAI_API_KEY.\n`
            + `  Then: node orchestrator/index.js --resume ${runId}`);
          console.log(`[AAL] PAUSED ${runId} (auth)`);
          state = advance(state, 'auth');
          break;
        }
        const reason = adapterErr.code === 'STALL' ? 'stall'
          : adapterErr.code === 'RETRY_EXHAUSTED' ? 'retry_exhausted'
          : 'adapter_failed';
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue(reason, adapterErr.message); continue; }
        recordAbort(reason);
        notifyOwner(runsDir, runId, `[${agentId}] stopped: ${adapterErr.message}`);
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: adapterErr.message });
        state = advance(state, 'error');
        break;
      }

      if (result.status === 'ERROR') {
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue('adapter_error', null); continue; }
        recordAbort('adapter_error');
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId });
        state = advance(state, 'error');
        break;
      }

      if (result.status === 'NO-OP') {
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue('build_no_op', null); continue; }
        recordAbort('qa_no_op');
        state = advance(state, 'error');
        break;
      }

      if (result.status === 'UNRECOGNIZED_SIGNAL') {
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue('unrecognized_signal', 'unrecognized signal from ' + agentId); continue; }
        recordAbort('unrecognized_signal');
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: 'unrecognized signal from ' + agentId });
        state = advance(state, 'error');
        break;
      }

      const priorCostMicros = cost.totalMicros();
      const agentCostMicros = cost.add(agentId, result.costEstimate);
      if (result.costEstimate) {
        telemetry.emit(EVENTS.AGENT_INVOCATION, runId, {
          agentId,
          provider:   result.costEstimate.provider || 'unknown',
          tier:       result.costEstimate.tier      || 'unknown',
          tokens_in:  result.costEstimate.tokens_in  || 0,
          tokens_out: result.costEstimate.tokens_out || 0,
          cost_usd:   Number(fromMicros(agentCostMicros)),
          status:     'ok'
        });
      }

      // Phase 10 Task 6 (b): debit the tenant wallet for this phase's metered
      // spend. providerCost x margin drains the prepaid balance (ADR-022).
      // Fires only for an authenticated, wallet-configured run; legacy runs skip.
      // The guard matches debitWallet's own contract (marginMultiplier >= 1), so
      // a misconfigured margin cleanly skips debiting instead of throwing mid-run.
      // Debit key = runId:phase:ordinal (orchestrator/debit-key.js). A replayed
      // write of the same execution is a no-op. A phase re-executed after a
      // loopback gets the next ordinal. The first phase after a resume reuses the
      // key of the run's latest debit when it is for the same phase (the run
      // paused after that phase's debit), so a resume never re-charges it.
      if (tenantContext && walletConfig && Number.isFinite(walletConfig.marginMultiplier) && walletConfig.marginMultiplier >= 1) {
        const ce = result.costEstimate || {};
        const debitRows = await store.ledger.listDebits(tenantContext, { runId });
        const reused = isFirstExecAfterResume ? lastDebitOrdinalIfPhase(debitRows, runId, agentId) : null;
        const idemKey = buildDebitIdemKey({
          runId,
          phase: agentId,
          ordinal: reused || nextDebitOrdinal(debitRows, runId, agentId)
        });
        await store.ledger.debitWallet(tenantContext, {
          idemKey,
          provider: ce.provider || 'unknown',
          model: ce.model || null,
          tokensIn: ce.tokens_in || 0,
          tokensOut: ce.tokens_out || 0,
          providerCostMicros: agentCostMicros,
          priorCumulativeMicros: priorCostMicros,
          marginMultiplier: walletConfig.marginMultiplier,
          runId
        });
      }

      envelopePath = result.reportFilePath;

      if (cost.overCap()) {
        const report = cost.report();
        saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'cap_breach' });
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'cap_breach', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        notifyOwner(runsDir, runId, `Cost cap exceeded ($${fmtUsd(report.total_usd)} >= $${report.cap_usd}). Resume with: node orchestrator/index.js --resume ${runId}`);
        console.log(`[AAL] PAUSED ${runId}`);
        state = advance(state, 'cap');
        break;
      }

      if (!envelopePath) {
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue('invalid_handover', 'adapter returned OK but no reportFilePath'); continue; }
        recordAbort('invalid_handover', { envelopePath: null });
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: 'adapter returned OK but no reportFilePath' });
        state = advance(state, 'error');
        break;
      }

      try {
        envelope = readAndValidateHandover(envelopePath);
      } catch (err) {
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue('invalid_handover', err.message); continue; }
        recordAbort('invalid_handover');
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: err.message });
        state = advance(state, 'error');
        break;
      }

      const isReturned = result.envelopeStatus === 'RETURNED' &&
        (agentId === 'qa-ai' || agentId === 'build-ai');
      const event = isReturned ? 'returned' : 'ok';
      state = advance(state, event);

      if (isReturned) {
        const report = cost.report();
        saveCheckpoint(runsDir, runId, { state, envelopePath, costReport: report });
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'returned', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
        console.log(`[AAL] LOOPBACK ${runId}`);
      }
    } else {
      if (state === STATES.INPUT_COMPLETE && envelopeRoutesToQa(envelope)) {
        console.log('[AAL] STATE ' + state + ' -> visual media product, routing to qa-ai instead of build-ai');
        state = STATES.QA_RUNNING;
      } else {
        state = advance(state, 'next');
      }
    }
  }

  const report = cost.report();
  telemetry.emit(EVENTS.COST_REPORT, runId, { ...report, runId, finalState: state });
  telemetry.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: report.total_usd });
  return { state, envelopePath, costReport: report, ...report };
}

async function resumeRun({ runId, newCapUsd, adapters, projectSlug = 'default', runsDir = 'runs', logsDir = 'logs', workDir, autoAcceptPermissions = false, agentSettings = {}, tenantContext = null, walletConfig = null, now = () => new Date().toISOString(), store = null }) {
  const snapDir = tenantContext && tenantContext.tenantId
    ? path.join(runsDir, tenantContext.tenantId)
    : runsDir;
  const cp = loadSnapshot(snapDir, runId);
  return executeRun({ runId, capUsd: newCapUsd, adapters, projectSlug, runsDir, logsDir, resumeFrom: cp, workDir, autoAcceptPermissions, agentSettings, tenantContext, walletConfig, now, store });
}

async function handleOwnerUAT({ runId, projectSlug, runsDir, envelopePath, finalReport }) {
  const { runOwnerUAT } = require('./uat-create-loop');
  const handoverProducer = require('./handover-producer');
  process.env.AAL_AGENT_ID = 'uat-create';
  const ownerResult = await runOwnerUAT({
    runId,
    projectSlug,
    vaultRoot: 'vault',
    handoverProducer,
    envelopePath: envelopePath || null
  });
  delete process.env.AAL_AGENT_ID;

  if (ownerResult.event === 'pass') {
    markFinalState(runsDir, runId, STATES.PHASE_COMPLETE);
    appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'complete', totalUsd: finalReport.total_usd, lanes: finalReport.lanes, cacheSavingsUsd: finalReport.cacheSavingsUsd });
    cleanupVault('vault', projectSlug);
    return { passed: true };
  }

  // OWNER_UAT --fail--> INPUT_RUNNING: persist a resumable snapshot so the
  // failed run can re-enter the pipeline with the UAT fail handover as input.
  saveFailure(runsDir, runId, {
    state: advance(STATES.OWNER_UAT, 'fail'),
    envelopePath: ownerResult.failHandoverPath || null,
    costReport: finalReport,
    reason: 'uat_fail'
  });
  appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'uat_fail', totalUsd: finalReport.total_usd, lanes: finalReport.lanes, cacheSavingsUsd: finalReport.cacheSavingsUsd });
  console.log(`[AAL] PAUSED ${runId}`);
  return { passed: false, failHandoverPath: ownerResult.failHandoverPath };
}

const REASONING_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

function parseReasoningEffort(value) {
  if (value == null) return undefined;
  if (!REASONING_EFFORT_LEVELS.includes(value)) {
    throw new Error(`Invalid --build-reasoning-effort '${value}'. Must be one of: ${REASONING_EFFORT_LEVELS.join(', ')}`);
  }
  return value;
}

module.exports = { executeRun, resumeRun, handleOwnerUAT, parseReasoningEffort };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get  = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };

  const projectSlug = get('--project-slug') || process.env.AAL_PROJECT_SLUG || 'default';
  const resumeId    = get('--resume');
  const capUsd      = parseFloat(get('--cap-usd') || process.env.AAL_CAP_USD || '5.00');
  const runId       = resumeId || `run-${Date.now()}`;
  const workDir             = get('--work-dir') || undefined;
  const autoAcceptPermissions = args.includes('--auto-accept-permissions');
  const runsDir             = 'runs';

  const agentSettings = {
    'input-ai': {
      effort:     get('--input-effort')      || 'Normal',
      costCap:    parseFloat(get('--input-cost-cap')  || '1.00'),
      timeoutSec: parseInt(get('--input-timeout')     || '120', 10),
      maxRetries: parseInt(get('--input-max-retries') || '2',   10),
    },
    'build-ai': {
      effort:          get('--build-effort')      || 'Normal',
      reasoningEffort: parseReasoningEffort(get('--build-reasoning-effort')),
      costCap:         parseFloat(get('--build-cost-cap')  || '3.00'),
      timeoutSec:      parseInt(get('--build-timeout')     || '300', 10),
      maxRetries:      parseInt(get('--build-max-retries') || '3',   10),
    },
    'qa-ai': {
      effort:     get('--qa-effort')         || 'Normal',
      costCap:    parseFloat(get('--qa-cost-cap')     || '1.00'),
      timeoutSec: parseInt(get('--qa-timeout')        || '120', 10),
      maxRetries: parseInt(get('--qa-max-retries')    || '2',   10),
    },
  };

  const adapters = {
    'input-ai':   require('../adapters/gemini'),
    'build-ai':   require('../adapters/claude-code'),
    'qa-ai':      require('../adapters/qa-ai'),
    'uat-create': require('../adapters/uat-create')
  };

  const fn = resumeId
    ? () => resumeRun({ runId: resumeId, newCapUsd: capUsd, adapters, projectSlug, workDir, autoAcceptPermissions, agentSettings })
    : () => executeRun({ runId, capUsd, adapters, projectSlug, workDir, autoAcceptPermissions, agentSettings });

  fn().then(async result => {
    const finalReport = result.costReport || { total_usd: 0, lanes: {}, cacheSavingsUsd: 0 };
    if (result.state === 'OWNER_UAT') {
      const uatResult = await handleOwnerUAT({ runId, projectSlug, runsDir, envelopePath: result.envelopePath, finalReport });
      if (uatResult.passed) {
        console.log('UAT PASSED. Run complete.');
        process.exit(0);
      } else {
        console.log('UAT FAILED. Fail handover written: ' + uatResult.failHandoverPath);
        console.log('Re-run the pipeline with: node orchestrator/index.js --resume ' + runId);
        process.exit(1);
      }
    } else {
      if (result.state === 'PHASE_COMPLETE') {
        appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'complete', totalUsd: finalReport.total_usd, lanes: finalReport.lanes, cacheSavingsUsd: finalReport.cacheSavingsUsd });
      }
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.state === 'PHASE_COMPLETE' ? 0 : 1);
    }
  }).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
