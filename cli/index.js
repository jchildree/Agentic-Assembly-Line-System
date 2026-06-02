const fs = require('fs');
const path = require('path');

const COMMANDS = ['start', 'status', 'resume', 'uat-pass', 'uat-fail', 'raise-cap'];

function parseArgs(argv) {
  const [,, command, ...rest] = argv;
  if (!COMMANDS.includes(command)) {
    throw new Error(`Unknown command: ${command}. Valid: ${COMMANDS.join(', ')}`);
  }
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].startsWith('--')) {
      const key = rest[i].slice(2);
      const nextVal = rest[i + 1];
      opts[key] = (nextVal && !nextVal.startsWith('--')) ? rest[++i] : true;
    }
  }
  return { command, opts };
}

function loadRunState(runsDir, runId) {
  const p = path.join(runsDir, runId, 'state.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function writeRunState(runsDir, runId, stateData) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(stateData, null, 2));
}

module.exports = { parseArgs, loadRunState, writeRunState, COMMANDS };
