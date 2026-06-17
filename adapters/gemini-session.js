const fs = require('fs');
const path = require('path');

function sessionPath(runsDir, runId) {
  return path.join(runsDir, runId, 'input-ai-session.json');
}

function loadHistory(runsDir, runId) {
  const p = sessionPath(runsDir, runId);
  if (!fs.existsSync(p)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(data.history) ? data.history : [];
  } catch {
    return [];
  }
}

function saveHistory(runsDir, runId, history) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const data = {
    runId,
    history: Array.isArray(history) ? history : [],
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(sessionPath(runsDir, runId), JSON.stringify(data, null, 2));
  return sessionPath(runsDir, runId);
}

module.exports = { loadHistory, saveHistory, sessionPath };
