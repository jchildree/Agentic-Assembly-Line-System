const os = require('os');
const path = require('path');
const fs = require('fs');
const { writeSnapshot, readSnapshot } = require('../snapshot');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-snap-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('write then read returns same fields', () => {
  writeSnapshot(tmpDir, 'run-001', {
    state: 'BUILD_RUNNING',
    envelopePath: '/vault/proj/handover/PHASE-03.md',
    totalCostUsd: 2.5,
    reason: 'cap_breach'
  });
  const snap = readSnapshot(tmpDir, 'run-001');
  expect(snap.state).toBe('BUILD_RUNNING');
  expect(snap.totalCostUsd).toBeCloseTo(2.5);
  expect(snap.reason).toBe('cap_breach');
  expect(snap.runId).toBe('run-001');
});

test('readSnapshot returns null when absent', () => {
  expect(readSnapshot(tmpDir, 'run-999')).toBeNull();
});

test('second write overwrites first', () => {
  writeSnapshot(tmpDir, 'run-002', { state: 'INPUT_RUNNING', envelopePath: null, totalCostUsd: 1, reason: 'cap_breach' });
  writeSnapshot(tmpDir, 'run-002', { state: 'BUILD_RUNNING', envelopePath: 'x.md', totalCostUsd: 3, reason: 'adapter_error' });
  const snap = readSnapshot(tmpDir, 'run-002');
  expect(snap.state).toBe('BUILD_RUNNING');
});
