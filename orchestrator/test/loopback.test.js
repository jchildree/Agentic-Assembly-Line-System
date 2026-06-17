const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { readLedger } = require('../ledger');

let tmpDir, runsDir, logsDir, logSpy, logs;

beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-loop-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY    = 'test-key';
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.OPENAI_API_KEY    = 'test-key';
  logs = [];
  logSpy = jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
});
afterEach(() => {
  logSpy.mockRestore();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

function makeSeq(seq, costUsd) {
  let i = 0;
  const ready = createStub({ status: 'OK', envelopeStatus: 'READY', costUsd });
  const ret   = createStub({ status: 'OK', envelopeStatus: 'RETURNED', costUsd });
  return {
    async runAgent(args) {
      const which = seq[Math.min(i, seq.length - 1)];
      i++;
      return (which === 'RETURNED' ? ret : ready).runAgent(args);
    },
    callCount() { return i; }
  };
}

test('build returned once then OK loops back through Input AI and completes to OWNER_UAT', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const adapters = {
    'input-ai':   input,
    'build-ai':   makeSeq(['RETURNED', 'READY'], 1),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-bld-loop', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(2);
});

test('build loop-back never logs [AAL] PAUSED', async () => {
  const adapters = {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   makeSeq(['RETURNED', 'READY'], 1),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  await executeRun({ runId: 'run-bld-nopause', capUsd: 100, adapters, runsDir, logsDir });
  expect(logs.some(l => l.includes('[AAL] PAUSED'))).toBe(false);
  expect(logs.some(l => l.includes('[AAL] LOOPBACK'))).toBe(true);
});

test('build that always returns is stopped only by the cost cap (ABORTED, cap_breach)', async () => {
  const adapters = {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', envelopeStatus: 'RETURNED', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-bld-runaway', capUsd: 5, adapters, runsDir, logsDir });
  expect(result.state).toBe('ABORTED');
  const cp = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-bld-runaway', 'snapshot.json'), 'utf8'));
  expect(cp.reason).toBe('cap_breach');
  const entry = readLedger(runsDir).find(e => e.runId === 'run-bld-runaway' && e.outcome === 'cap_breach');
  expect(entry).toBeDefined();
});

test('qa returned once then OK loops back and completes (parity with build)', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const adapters = {
    'input-ai':   input,
    'build-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'qa-ai':      makeSeq(['RETURNED', 'READY'], 1),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-qa-loop', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(2);
});
