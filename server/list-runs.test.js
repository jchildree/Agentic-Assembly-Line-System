'use strict';
const os = require('os');
const path = require('path');
const fs = require('fs');
const { writeSnapshot } = require('../orchestrator/snapshot');
const { listRunsFromDir } = require('./list-runs');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-runs-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('returns [] when runs dir does not exist', () => {
  expect(listRunsFromDir(path.join(tmpDir, 'no-such'))).toEqual([]);
});

test('returns [] for an empty runs dir', () => {
  expect(listRunsFromDir(tmpDir)).toEqual([]);
});

test('returns entry with runId and state from snapshot', () => {
  writeSnapshot(tmpDir, 'run-001', { state: 'BUILD_RUNNING', totalCostUsd: null, reason: null });
  const runs = listRunsFromDir(tmpDir);
  expect(runs).toHaveLength(1);
  expect(runs[0].runId).toBe('run-001');
  expect(runs[0].state).toBe('BUILD_RUNNING');
});

test('includes totalUsd when snapshot has totalCostUsd', () => {
  writeSnapshot(tmpDir, 'run-002', { state: 'PHASE_COMPLETE', totalCostUsd: 3.75, reason: null });
  const runs = listRunsFromDir(tmpDir);
  expect(runs[0].totalUsd).toBeCloseTo(3.75);
});

test('omits totalUsd when snapshot has no cost data', () => {
  writeSnapshot(tmpDir, 'run-003', { state: 'ABORTED', totalCostUsd: null, reason: 'cap_breach' });
  const runs = listRunsFromDir(tmpDir);
  expect(runs[0]).not.toHaveProperty('totalUsd');
});

test('returns state: null for a run dir with no snapshot', () => {
  fs.mkdirSync(path.join(tmpDir, 'run-ghost'));
  const runs = listRunsFromDir(tmpDir);
  expect(runs[0]).toEqual({ runId: 'run-ghost', state: null });
});
