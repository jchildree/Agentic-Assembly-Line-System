const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeHandover } = require('../orchestrator/handover-producer');

const AGENT_TO_NEXT = { 'input-ai': 'build-ai', 'build-ai': 'qa-ai', 'qa-ai': 'uat-create', 'uat-create': 'owner' };
const AGENT_PROVIDER = { 'input-ai': 'gemini', 'build-ai': 'claude-code', 'qa-ai': 'openai', 'uat-create': 'local', 'orchestrator': 'stub' };

function createStub({
  status         = 'OK',
  envelopeStatus = 'READY',
  costUsd        = 0.01,
  failTimes      = 0
} = {}) {
  let calls = 0;
  return {
    async runAgent({ handoverFilePath, runId, agentId }) {
      calls++;
      const effectiveStatus = (calls <= failTimes) ? 'RETRYABLE' : status;

      if (effectiveStatus !== 'OK') {
        return {
          reportFilePath: null,
          status: effectiveStatus,
          envelopeStatus,
          // tokens_in = costUsd * 100_000 produces costUsd when passed through costUsd('stub', ...) with perMIn=10
      costEstimate: { provider: 'stub', tokens_in: Math.round(costUsd * 100_000), tokens_out: 0, raw: {} }
        };
      }

      const toAgent = AGENT_TO_NEXT[agentId] || 'orchestrator';
      const envelope = {
        schema_version: '1.0',
        run_id: runId,
        handover_id: `${agentId.toUpperCase()}-TO-${toAgent.toUpperCase()}-${runId}`,
        phase_id: '03',
        from_agent: agentId,
        from_provider: AGENT_PROVIDER[agentId] || 'stub',
        to_agent: toAgent,
        to_provider: AGENT_PROVIDER[toAgent] || 'stub',
        issued_at: new Date().toISOString(),
        status: envelopeStatus,
        replaces: null,
        languages_declared: ['javascript'],
        source_files: [],
        acceptance_criteria: [{ id: 'AC-stub-01', description: 'Stub criteria.' }],
        open_questions: [],
        blockers: [],
        confidence: 'high',
        producer_run_log: `runs/${runId}/${agentId}.log`,
        producer_cost_estimate_usd: costUsd
      };

      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), `stub-${runId}-`));
      const outPath = path.join(outDir, `${agentId}-handover.md`);
      writeHandover({ envelope, body: '', outPath });

      return {
        reportFilePath: outPath,
        status: effectiveStatus,
        envelopeStatus,
        // tokens_in = costUsd * 100_000 produces costUsd when passed through costUsd('stub', ...) with perMIn=10
      costEstimate: { provider: 'stub', tokens_in: Math.round(costUsd * 100_000), tokens_out: 0, raw: {} }
      };
    },
    callCount() { return calls; }
  };
}

module.exports = { createStub };
