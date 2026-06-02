const fs = require('fs');
const path = require('path');

function notify(logsDir, event, detail) {
  const entry = JSON.stringify({ event, detail, at: new Date().toISOString() });
  fs.mkdirSync(logsDir, { recursive: true });
  fs.appendFileSync(path.join(logsDir, 'notifications.jsonl'), entry + '\n');
  process.stderr.write(`[AAL] ${event}: ${JSON.stringify(detail)}\n`);
}

module.exports = { notify };
