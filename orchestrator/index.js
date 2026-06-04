const { advance, STATES, TERMINAL, RUNNING_STATES } = require('./states');
const { CostTracker } = require('./cost-tracker');
const { writeSnapshot, readSnapshot } = require('./snapshot');
const { AclGuard } = require('./acl-guard');
const { createTelemetry, EVENTS } = require('./telemetry');
const { readAndValidateHandover } = require('./handover-producer');

const ADAPTER_FOR_STATE = {
  INPUT_RUNNING: 'input-ai',
  BUILD_RUNNING: 'build-ai',
  QA_RUNNING:    'qa-ai',
  UAT_RUNNING:   'uat-create'
};

async function executeRun({
  runId, capUsd, adapters, projectSlug = 'default', runsDir = 'runs', logsDir = 'logs', resumeFrom = null
}) {
  const cost     = new CostTracker(capUsd);
  const aclGuard = new AclGuard(3);
  const telemetry = createTelemetry({ runsDir, logsDir });

  if (resumeFrom && resumeFrom.totalCostUsd) {
    cost.add('_preabort', { usd: resumeFrom.totalCostUsd });
  }

  let state        = resumeFrom ? resumeFrom.state : advance(STATES.INIT, 'start');
  let envelopePath = resumeFrom ? resumeFrom.envelopePath : null;

  while (!TERMINAL.has(state) && state !== STATES.OWNER_UAT) {
    if (RUNNING_STATES.has(state)) {
      const agentId = ADAPTER_FOR_STATE[state];
      const adapter = adapters[agentId];

      if (cost.overCap()) {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'cap_breach' });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        state = advance(state, 'cap');
        break;
      }

      if (aclGuard.isHalted(agentId)) {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'acl_halt' });
        telemetry.emit(EVENTS.ACL_HALT, runId, { agentId });
        state = advance(state, 'error');
        break;
      }

      process.env.AAL_AGENT_ID = agentId;
      let result;
      try {
        result = await adapter.runAgent({ handoverFilePath: envelopePath, runId, agentId, projectSlug });
      } finally {
        delete process.env.AAL_AGENT_ID;
      }

      if (result.status === 'ERROR') {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'adapter_error' });
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId });
        state = advance(state, 'error');
        break;
      }

      if (result.status === 'NO-OP') {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'qa_no_op' });
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: 'QA returned NO-OP: staging list was empty' });
        state = advance(state, 'error');
        break;
      }
      cost.add(agentId, result.costEstimate);
      if (result.costEstimate) {
        telemetry.emit(EVENTS.AGENT_INVOCATION, runId, {
          agentId,
          provider:   result.costEstimate.provider || 'unknown',
          tier:       result.costEstimate.tier      || 'unknown',
          tokens_in:  result.costEstimate.tokens_in  || 0,
          tokens_out: result.costEstimate.tokens_out || 0,
          cost_usd:   result.costEstimate.usd        || 0,
          status:     'ok'
        });
      }

      envelopePath = result.reportFilePath;

      if (cost.overCap()) {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'cap_breach' });
        telemetry.emit(EVENTS.COST_BREACH, runId, { state });
        state = advance(state, 'cap');
        break;
      }

      if (!envelopePath) {
        writeSnapshot(runsDir, runId, { state, envelopePath: null, totalCostUsd: cost.report().total_usd, reason: 'invalid_handover' });
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: 'adapter returned OK but no reportFilePath' });
        state = advance(state, 'error');
        break;
      }

      try {
        readAndValidateHandover(envelopePath);
      } catch (err) {
        writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'invalid_handover' });
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: err.message });
        state = advance(state, 'error');
        break;
      }

      const event = (agentId === 'qa-ai' && result.envelopeStatus === 'RETURNED') ? 'returned' : 'ok';
      state = advance(state, event);
    } else {
      state = advance(state, 'next');
    }
  }

  const report = cost.report();
  telemetry.emit(EVENTS.COST_REPORT, runId, { ...report, runId, finalState: state });
  telemetry.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: report.total_usd });
  return { state, envelopePath, ...report };
}

async function resumeRun({ runId, newCapUsd, adapters, projectSlug = 'default', runsDir = 'runs', logsDir = 'logs' }) {
  const cp = readSnapshot(runsDir, runId);
  if (!cp) throw new Error(`No snapshot found for run: ${runId}`);
  return executeRun({ runId, capUsd: newCapUsd, adapters, projectSlug, runsDir, logsDir, resumeFrom: cp });
}

module.exports = { executeRun, resumeRun };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get  = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };

  const projectSlug = get('--project-slug') || process.env.AAL_PROJECT_SLUG || 'default';
  const resumeId    = get('--resume');
  const capUsd      = parseFloat(get('--cap-usd') || process.env.AAL_CAP_USD || '5.00');
  const runId       = resumeId || `run-${Date.now()}`;

  const adapters = {
    'input-ai':   require('../adapters/gemini'),
    'build-ai':   require('../adapters/claude-code'),
    'qa-ai':      require('../adapters/qa-ai'),
    'uat-create': require('../adapters/uat-create')
  };

  const fn = resumeId
    ? () => resumeRun({ runId: resumeId, newCapUsd: capUsd, adapters, projectSlug })
    : () => executeRun({ runId, capUsd, adapters, projectSlug });

  fn().then(async result => {
    if (result.state === 'OWNER_UAT') {
      const { runOwnerUAT } = require('./uat-create-loop');
      const handoverProducer = require('./handover-producer');
      const ownerResult = await runOwnerUAT({
        runId,
        projectSlug,
        vaultRoot: 'vault',
        handoverProducer,
        envelopePath: result.envelopePath || null
      });
      if (ownerResult.event === 'pass') {
        console.log('UAT PASSED. Run complete.');
        process.exit(0);
      } else {
        console.log('UAT FAILED. Fail handover written: ' + ownerResult.failHandoverPath);
        console.log('Re-run the pipeline with: node orchestrator/index.js --resume ' + runId);
        process.exit(1);
      }
    } else {
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.state === 'PHASE_COMPLETE' ? 0 : 1);
    }
  }).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
