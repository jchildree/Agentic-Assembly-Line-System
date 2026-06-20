'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function tmpRunsDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aal-uat-resume-'));
}

describe('handleOwnerUAT resume snapshot', () => {
  afterEach(() => { jest.resetModules(); jest.dontMock('../uat-create-loop'); });

  it('writes a resumable snapshot on UAT fail so the run can be resumed', async () => {
    const runsDir = tmpRunsDir();
    jest.resetModules();
    jest.doMock('../uat-create-loop', () => ({
      runOwnerUAT: jest.fn().mockResolvedValue({ event: 'fail', failHandoverPath: '/vault/proj/uat-fail.md' })
    }));

    const { handleOwnerUAT } = require('../index');
    const { loadSnapshot } = require('../run-recovery');

    const result = await handleOwnerUAT({
      runId: 'run-uatfail-01', projectSlug: 'proj', runsDir,
      envelopePath: '/vault/proj/uat-package.md',
      finalReport: { total_usd: 2.5, lanes: {}, cacheSavingsUsd: 0 }
    });

    expect(result.passed).toBe(false);
    expect(result.failHandoverPath).toBe('/vault/proj/uat-fail.md');

    const snap = loadSnapshot(runsDir, 'run-uatfail-01');
    expect(snap.state).toBe('INPUT_RUNNING');
    expect(snap.envelopePath).toBe('/vault/proj/uat-fail.md');
    expect(snap.reason).toBe('uat_fail');
  });

  it('marks the run PHASE_COMPLETE on UAT pass', async () => {
    const runsDir = tmpRunsDir();
    fs.mkdirSync(path.join(runsDir, 'run-pass-01'), { recursive: true });
    fs.writeFileSync(path.join(runsDir, 'run-pass-01', 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT' }));

    jest.resetModules();
    jest.doMock('../uat-create-loop', () => ({
      runOwnerUAT: jest.fn().mockResolvedValue({ event: 'pass' })
    }));
    jest.doMock('../vault-cleanup', () => ({ cleanupVault: jest.fn() }));

    const { handleOwnerUAT } = require('../index');

    const result = await handleOwnerUAT({
      runId: 'run-pass-01', projectSlug: 'proj', runsDir,
      envelopePath: '/vault/proj/uat-package.md',
      finalReport: { total_usd: 1, lanes: {}, cacheSavingsUsd: 0 }
    });

    expect(result.passed).toBe(true);
    const data = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-pass-01', 'cost-report.json'), 'utf8'));
    expect(data.finalState).toBe('PHASE_COMPLETE');

    jest.dontMock('../vault-cleanup');
  });
});
