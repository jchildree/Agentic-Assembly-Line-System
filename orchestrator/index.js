const { advance, STATES, TERMINAL, RUNNING_STATES } = require('./states');
const { CostTracker } = require('./cost-tracker');
const { writeCheckpoint, readCheckpoint } = require('./checkpoint');
const { AclGuard } = require('./acl-guard');
const { notify } = require('./notifications');
const { emitCostReport, emitAgentInvocation, updateDailyRollup } = require('./observability');
const { readAndValidateHandover } = require('./handover-producer');

const ADAPTER_FOR_STATE = {
  INPUT_RUNNING: 'input-ai',
  BUILD_RUNNING: 'build-ai',
  QA_RUNNING:    'qa-ai'
};

async function executeRun({
  runId, capUsd, adapters, runsDir = 'runs', logsDir = 'logs', resumeFrom = null
}) {
  const cost     = new CostTracker(capUsd);
  const aclGuard = new AclGuard(3);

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
        writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'cap_breach' });
        notify(logsDir, 'cost_breach', { runId, state });
        state = advance(state, 'cap');
        break;
      }

      if (aclGuard.isHalted(agentId)) {
        writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'acl_halt' });
        notify(logsDir, 'acl_halt', { runId, agentId });
        state = advance(state, 'error');
        break;
      }

      process.env.AAL_AGENT_ID = agentId;
      let result;
      try {
        result = await adapter.runAgent({ handoverFilePath: envelopePath, runId, agentId });
      } finally {
        delete process.env.AAL_AGENT_ID;
      }

      cost.add(agentId, result.costEstimate);
      if (result.costEstimate) {
        emitAgentInvocation(runsDir, runId, {
          agentId,
          tier:       result.costEstimate.tier || 'unknown',
          tokens_in:  result.costEstimate.tokens_in  || 0,
          tokens_out: result.costEstimate.tokens_out || 0
        });
      }
      envelopePath = result.reportFilePath;

      if (result.status === 'ERROR') {
        writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'adapter_error' });
        notify(logsDir, 'adapter_error', { runId, state, agentId });
        state = advance(state, 'error');
        break;
      }

      if (cost.overCap()) {
        writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'cap_breach' });
        notify(logsDir, 'cost_breach', { runId, state });
        state = advance(state, 'cap');
        break;
      }

      if (!envelopePath) {
        writeCheckpoint(runsDir, runId, { state, envelopePath: null, totalCostUsd: cost.report().total_usd, reason: 'invalid_handover' });
        notify(logsDir, 'adapter_error', { runId, state, agentId, detail: 'adapter returned OK but no reportFilePath' });
        state = advance(state, 'error');
        break;
      }

      try {
        readAndValidateHandover(envelopePath);
      } catch (err) {
        writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd: cost.report().total_usd, reason: 'invalid_handover' });
        notify(logsDir, 'adapter_error', { runId, state, agentId, detail: err.message });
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
  emitCostReport(runsDir, runId, { ...report, runId, finalState: state });
  updateDailyRollup(runsDir, report.total_usd);
  return { state, ...report };
}

async function resumeRun({ runId, newCapUsd, adapters, runsDir = 'runs', logsDir = 'logs' }) {
  const cp = readCheckpoint(runsDir, runId);
  if (!cp) throw new Error(`No checkpoint found for run: ${runId}`);
  return executeRun({ runId, capUsd: newCapUsd, adapters, runsDir, logsDir, resumeFrom: cp });
}

module.exports = { executeRun, resumeRun };
