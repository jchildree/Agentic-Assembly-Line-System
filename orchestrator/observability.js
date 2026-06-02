const fs = require('fs');
const path = require('path');

function emitVaultWrite(logsDir, { agentId, filePath, sha256 }) {
  fs.mkdirSync(logsDir, { recursive: true });
  const entry = JSON.stringify({ at: new Date().toISOString(), agentId, filePath, sha256 });
  fs.appendFileSync(path.join(logsDir, 'vault-writes.jsonl'), entry + '\n');
}

function emitAclViolation(logsDir, { agentId, filePath, reason }) {
  fs.mkdirSync(logsDir, { recursive: true });
  const line = `${new Date().toISOString()} agent=${agentId} path=${filePath} reason="${reason}"\n`;
  fs.appendFileSync(path.join(logsDir, 'acl-violations.log'), line);
}

function emitCostReport(runsDir, runId, costReport) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify(costReport, null, 2));
}

function emitAgentInvocation(runsDir, runId, { agentId, tier, tokens_in, tokens_out }) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const entry = JSON.stringify({ run_id: runId, agent: agentId, tier, input_tokens: tokens_in, output_tokens: tokens_out });
  fs.appendFileSync(path.join(dir, 'agent-invocations.jsonl'), entry + '\n');
}

function updateDailyRollup(runsDir, costUsd) {
  const p = path.join(runsDir, '_daily-cost.json');
  fs.mkdirSync(runsDir, { recursive: true });
  let data = {};
  if (fs.existsSync(p)) data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  data[today] = (data[today] || 0) + costUsd;
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}

module.exports = { emitVaultWrite, emitAclViolation, emitCostReport, emitAgentInvocation, updateDailyRollup };
