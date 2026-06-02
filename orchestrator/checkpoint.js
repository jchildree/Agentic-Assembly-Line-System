const fs = require('fs');
const path = require('path');

function writeCheckpoint(runsDir, runId, { state, envelopePath, totalCostUsd, reason }) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const data = { runId, state, envelopePath, totalCostUsd, reason,
                 abortedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify(data, null, 2));
  return path.join(dir, 'checkpoint.json');
}

function readCheckpoint(runsDir, runId) {
  const p = path.join(runsDir, runId, 'checkpoint.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

module.exports = { writeCheckpoint, readCheckpoint };
