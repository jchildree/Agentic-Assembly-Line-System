const fs = require('fs');
const os = require('os');
const path = require('path');
const { appendLedgerEntry, readLedger } = require('../ledger');

function tmpRunsDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aal-runs-'));
}

test('appendLedgerEntry writes a JSON line readable by readLedger', () => {
  const runsDir = tmpRunsDir();
  appendLedgerEntry(runsDir, {
    runId: 'run-1', projectSlug: 'proj', outcome: 'complete',
    totalUsd: 1.23, lanes: { 'input-ai': 0.5, 'build-ai': 0.73 }
  });

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ runId: 'run-1', outcome: 'complete', totalUsd: 1.23 });
});

test('appendLedgerEntry appends without overwriting prior entries', () => {
  const runsDir = tmpRunsDir();
  appendLedgerEntry(runsDir, { runId: 'run-1', projectSlug: 'a', outcome: 'complete', totalUsd: 1, lanes: {} });
  appendLedgerEntry(runsDir, { runId: 'run-2', projectSlug: 'b', outcome: 'cap_breach', totalUsd: 5, lanes: {} });

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(2);
  expect(entries.map(e => e.runId)).toEqual(['run-1', 'run-2']);
});

test('readLedger returns empty array when ledger file does not exist', () => {
  const runsDir = tmpRunsDir();
  expect(readLedger(runsDir)).toEqual([]);
});

test('appendLedgerEntry round-trips an optional cacheSavingsUsd field', () => {
  const runsDir = tmpRunsDir();
  appendLedgerEntry(runsDir, {
    runId: 'run-1', projectSlug: 'proj', outcome: 'complete',
    totalUsd: 1.23, lanes: { 'build-ai': 1.23 }, cacheSavingsUsd: 0.45
  });

  const entries = readLedger(runsDir);
  expect(entries[0].cacheSavingsUsd).toBeCloseTo(0.45);
});

test('readLedger skips malformed lines without throwing', () => {
  const runsDir = tmpRunsDir();
  fs.mkdirSync(runsDir, { recursive: true });
  fs.writeFileSync(path.join(runsDir, 'ledger.jsonl'), '{"runId":"run-1","outcome":"complete","totalUsd":1,"lanes":{}}\nnot json\n', 'utf8');

  const entries = readLedger(runsDir);
  expect(entries).toHaveLength(1);
  expect(entries[0].runId).toBe('run-1');
});
