const os = require('os');
const path = require('path');
const fs = require('fs');
const { writeCheckpoint, readCheckpoint } = require('../checkpoint');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-cp-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('write then read returns same fields', () => {
  writeCheckpoint(tmpDir, 'run-001', {
    state: 'BUILD_RUNNING',
    envelopePath: '/vault/proj/handover/PHASE-03.md',
    totalCostUsd: 2.5,
    reason: 'cap_breach'
  });
  const cp = readCheckpoint(tmpDir, 'run-001');
  expect(cp.state).toBe('BUILD_RUNNING');
  expect(cp.totalCostUsd).toBeCloseTo(2.5);
  expect(cp.reason).toBe('cap_breach');
  expect(cp.runId).toBe('run-001');
});

test('readCheckpoint returns null when absent', () => {
  expect(readCheckpoint(tmpDir, 'run-999')).toBeNull();
});

test('second write overwrites first', () => {
  writeCheckpoint(tmpDir, 'run-002', { state: 'INPUT_RUNNING', envelopePath: null, totalCostUsd: 1, reason: 'cap_breach' });
  writeCheckpoint(tmpDir, 'run-002', { state: 'BUILD_RUNNING', envelopePath: 'x.md', totalCostUsd: 3, reason: 'adapter_error' });
  const cp = readCheckpoint(tmpDir, 'run-002');
  expect(cp.state).toBe('BUILD_RUNNING');
});
