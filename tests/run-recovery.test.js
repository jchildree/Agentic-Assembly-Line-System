'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { saveFailure, loadSnapshot, markFinalState } = require('../orchestrator/run-recovery');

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

  it('loadSnapshot reports already-completed only for terminal finalStates', () => {
    const dir = path.join(runsDir, 'run-done');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'PHASE_COMPLETE' }));
    expect(() => loadSnapshot(runsDir, 'run-done'))
      .toThrow('Run run-done already completed (finalState: PHASE_COMPLETE). Nothing to resume.');
  });

  it('loadSnapshot does NOT report OWNER_UAT (non-terminal) as already-completed', () => {
    const dir = path.join(runsDir, 'run-uat');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT' }));
    expect(() => loadSnapshot(runsDir, 'run-uat'))
      .toThrow('No snapshot found for run: run-uat');
  });

  it('a UAT-fail snapshot (OWNER_UAT --fail--> INPUT_RUNNING) is resumable', () => {
    saveFailure(runsDir, 'run-uatfail', {
      state: 'INPUT_RUNNING',
      envelopePath: '/vault/proj/uat-fail-handover.md',
      costReport: { total_usd: 2.5 },
      reason: 'uat_fail'
    });
    const snap = loadSnapshot(runsDir, 'run-uatfail');
    expect(snap.state).toBe('INPUT_RUNNING');
    expect(snap.envelopePath).toBe('/vault/proj/uat-fail-handover.md');
    expect(snap.reason).toBe('uat_fail');
  });

  it('markFinalState updates cost-report.json so a passed run reads as completed', () => {
    const dir = path.join(runsDir, 'run-pass');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT', total_usd: 1 }));
    markFinalState(runsDir, 'run-pass', 'PHASE_COMPLETE');
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'cost-report.json'), 'utf8'));
    expect(data.finalState).toBe('PHASE_COMPLETE');
    expect(data.total_usd).toBe(1);
    expect(() => loadSnapshot(runsDir, 'run-pass'))
      .toThrow('Run run-pass already completed (finalState: PHASE_COMPLETE). Nothing to resume.');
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
