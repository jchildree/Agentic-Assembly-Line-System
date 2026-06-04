const fs = require('fs');
const path = require('path');

const EVENTS = {
  COST_BREACH:      'cost_breach',
  ACL_HALT:         'acl_halt',
  ADAPTER_ERROR:    'adapter_error',
  AGENT_INVOCATION: 'agent_invocation',
  COST_REPORT:      'cost_report',
  DAILY_ROLLUP:     'daily_rollup',
  VAULT_WRITE:      'vault_write',
  ACL_VIOLATION:    'acl_violation'
};

const NOTIFICATION_EVENTS = new Set([
  EVENTS.COST_BREACH, EVENTS.ACL_HALT, EVENTS.ADAPTER_ERROR
]);

function createTelemetry({ runsDir, logsDir }) {
  function emit(event, runId, payload = {}) {
    const at = new Date().toISOString();

    if (NOTIFICATION_EVENTS.has(event)) {
      fs.mkdirSync(logsDir, { recursive: true });
      fs.appendFileSync(
        path.join(logsDir, 'notifications.jsonl'),
        JSON.stringify({ event, runId, payload, at }) + '\n'
      );
      process.stderr.write(`[AAL] ${event}: ${JSON.stringify({ runId, ...payload })}\n`);
      return;
    }

    if (event === EVENTS.AGENT_INVOCATION) {
      const { agentId, provider, tier, tokens_in, tokens_out, cost_usd, status = 'ok' } = payload;
      const entry = JSON.stringify({
        ts: at, run_id: runId, agent: agentId, provider, tier,
        tokens_in, tokens_out, cost_usd, status
      });
      const dir = path.join(runsDir, runId);
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'agent-invocations.jsonl'), entry + '\n');
      fs.mkdirSync(logsDir, { recursive: true });
      fs.appendFileSync(path.join(logsDir, 'credential-use.jsonl'), entry + '\n');
      return;
    }

    if (event === EVENTS.COST_REPORT) {
      const dir = path.join(runsDir, runId);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify(payload, null, 2));
      return;
    }

    if (event === EVENTS.DAILY_ROLLUP) {
      const p = path.join(runsDir, '_daily-cost.json');
      fs.mkdirSync(runsDir, { recursive: true });
      let data = {};
      if (fs.existsSync(p)) data = JSON.parse(fs.readFileSync(p, 'utf8'));
      const today = at.slice(0, 10);
      data[today] = (data[today] || 0) + payload.costUsd;
      fs.writeFileSync(p, JSON.stringify(data, null, 2));
      return;
    }

    if (event === EVENTS.VAULT_WRITE) {
      fs.mkdirSync(logsDir, { recursive: true });
      fs.appendFileSync(
        path.join(logsDir, 'vault-writes.jsonl'),
        JSON.stringify({ at, ...payload }) + '\n'
      );
      return;
    }

    if (event === EVENTS.ACL_VIOLATION) {
      fs.mkdirSync(logsDir, { recursive: true });
      const { agentId, filePath, reason } = payload;
      fs.appendFileSync(
        path.join(logsDir, 'acl-violations.log'),
        `${at} agent=${agentId} path=${filePath} reason="${reason}"\n`
      );
      return;
    }

    throw new Error(`Unknown telemetry event: ${event}`);
  }

  return { emit };
}

module.exports = { createTelemetry, EVENTS };
