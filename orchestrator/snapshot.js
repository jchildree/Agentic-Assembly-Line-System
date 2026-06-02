const fs = require('fs');
const path = require('path');

function writeSnapshot(runsDir, runId, { state, envelopePath, totalCostUsd, reason }) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const data = { runId, state, envelopePath, totalCostUsd, reason,
                 abortedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, 'snapshot.json'), JSON.stringify(data, null, 2));
  return path.join(dir, 'snapshot.json');
}

function readSnapshot(runsDir, runId) {
  const p = path.join(runsDir, runId, 'snapshot.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

module.exports = { writeSnapshot, readSnapshot };
