'use strict';

const fs = require('fs');
const path = require('path');

function ledgerPath(runsDir) {
  return path.join(runsDir, 'ledger.jsonl');
}

function appendLedgerEntry(runsDir, entry) {
  fs.mkdirSync(runsDir, { recursive: true });
  const line = JSON.stringify({ timestamp: new Date().toISOString(), ...entry });
  fs.appendFileSync(ledgerPath(runsDir), line + '\n', 'utf8');
}

function readLedger(runsDir) {
  const file = ledgerPath(runsDir);
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const entries = [];
  for (const line of lines) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      continue;
    }
  }
  return entries;
}

module.exports = { appendLedgerEntry, readLedger };
