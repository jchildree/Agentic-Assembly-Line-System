'use strict';

const fs = require('fs');
const path = require('path');

function notifyOwner(runsDir, runId, message) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'notification.txt'), message + '\n');
  process.stderr.write('[AAL] OWNER_NOTIFY: ' + message + '\n');
}

module.exports = { notifyOwner };
