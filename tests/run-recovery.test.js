'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { saveFailure, loadSnapshot } = require('../orchestrator/run-recovery');

describe('run-recovery', () => {
  let runsDir;
  beforeEach(() => { runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-rec-')); });
  afterEach(() => { fs.rmSync(runsDir, { recursive: true, force: true }); });

  it('saveFailure writes a snapshot readable by loadSnapshot', () => {
    saveFailure(runsDir, 'run-1', {
      state: 'BUILD_RUNNING',
      envelopePath: '/vault/proj/handover.md',
      costReport: { total_usd: 1.23 },
      reason: 'adapter_error'
    });
    const snap = loadSnapshot(runsDir, 'run-1');
    expect(snap.state).toBe('BUILD_RUNNING');
    expect(snap.envelopePath).toBe('/vault/proj/handover.md');
    expect(snap.totalCostUsd).toBe(1.23);
    expect(snap.reason).toBe('adapter_error');
  });

  it('loadSnapshot throws a descriptive error when run has no snapshot', () => {
    expect(() => loadSnapshot(runsDir, 'ghost-run'))
      .toThrow('No snapshot found for run: ghost-run');
  });

  it('loadSnapshot reports already-completed when a cost-report with finalState exists', () => {
    const dir = path.join(runsDir, 'run-done');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT' }));
    expect(() => loadSnapshot(runsDir, 'run-done'))
      .toThrow('Run run-done already completed (finalState: OWNER_UAT). Nothing to resume.');
  });

  it('loadSnapshot falls back to the generic message when cost-report lacks finalState', () => {
    const dir = path.join(runsDir, 'run-partial');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ total_usd: 0 }));
    expect(() => loadSnapshot(runsDir, 'run-partial'))
      .toThrow('No snapshot found for run: run-partial');
  });

  it('saveFailure writes zero cost when costReport is null', () => {
    saveFailure(runsDir, 'run-2', {
      state: 'INPUT_RUNNING',
      envelopePath: null,
      costReport: null,
      reason: 'adapter_error'
    });
    const snap = loadSnapshot(runsDir, 'run-2');
    expect(snap.totalCostUsd).toBe(0);
    expect(snap.reason).toBe('adapter_error');
  });
});
