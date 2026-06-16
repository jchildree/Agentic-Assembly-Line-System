const os = require('os');
const path = require('path');
const fs = require('fs');
const { readLedger } = require('../ledger');

jest.mock('../uat-create-loop');

let tmpDir, runsDir, vaultDir, cwdBefore;

beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-uat-'));
  runsDir = path.join(tmpDir, 'runs');
  vaultDir = path.join(tmpDir, 'vault');
  fs.mkdirSync(vaultDir, { recursive: true });
  cwdBefore = process.cwd();
  process.chdir(tmpDir);
  jest.resetModules();
});

afterEach(() => {
  process.chdir(cwdBefore);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('UAT FAIL writes uat_fail ledger entry and prints [AAL] PAUSED', async () => {
  const { runOwnerUAT } = require('../uat-create-loop');
  runOwnerUAT.mockResolvedValue({ event: 'fail', failHandoverPath: '/vault/fail-handover.md' });

  const { handleOwnerUAT } = require('../index');
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

  const result = await handleOwnerUAT({
    runId: 'run-uat-fail-test',
    projectSlug: 'verify-uat-fail',
    runsDir,
    envelopePath: '/some/envelope.json',
    finalReport: { total_usd: 2.5, lanes: { 'input-ai': 1, 'build-ai': 1.5 } }
  });

  const loggedPaused = logSpy.mock.calls.some(call => call[0] === '[AAL] PAUSED run-uat-fail-test');
  logSpy.mockRestore();

  expect(result.passed).toBe(false);
  expect(result.failHandoverPath).toBe('/vault/fail-handover.md');

  const entries = readLedger(runsDir);
  const entry = entries.find(e => e.runId === 'run-uat-fail-test');
  expect(entry).toBeDefined();
  expect(entry.outcome).toBe('uat_fail');
  expect(entry.totalUsd).toBeCloseTo(2.5);
  expect(entry.lanes).toEqual({ 'input-ai': 1, 'build-ai': 1.5 });

  expect(loggedPaused).toBe(true);
});

test('UAT PASS writes complete ledger entry and does not print [AAL] PAUSED', async () => {
  const { runOwnerUAT } = require('../uat-create-loop');
  runOwnerUAT.mockResolvedValue({ event: 'pass', failHandoverPath: null });

  const { handleOwnerUAT } = require('../index');
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

  const result = await handleOwnerUAT({
    runId: 'run-uat-pass-test',
    projectSlug: 'verify-uat-pass',
    runsDir,
    envelopePath: '/some/envelope.json',
    finalReport: { total_usd: 3, lanes: {} }
  });

  const loggedPaused = logSpy.mock.calls.some(call => call[0] === '[AAL] PAUSED run-uat-pass-test');
  logSpy.mockRestore();

  expect(result.passed).toBe(true);

  const entries = readLedger(runsDir);
  const entry = entries.find(e => e.runId === 'run-uat-pass-test');
  expect(entry).toBeDefined();
  expect(entry.outcome).toBe('complete');

  expect(loggedPaused).toBe(false);
});
