const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { readLedger } = require('../ledger');

let tmpDir, runsDir, logsDir;
beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-abort-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
});

function adapters(buildOverride) {
  return {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   buildOverride,
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
}

function rowsFor(runId) {
  return readLedger(runsDir).filter(r => r.runId === runId);
}

test('a build ERROR abort writes exactly one cost-ledger row carrying the run cost', async () => {
  const result = await executeRun({
    runId: 'run-err1', capUsd: 100, adapters: adapters(createStub({ status: 'ERROR', costUsd: 0 })), runsDir, logsDir,
  });
  const rows = rowsFor('run-err1');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('adapter_error');
  // input-ai already ran (cost ~1) before the build error -- that spend is recorded.
  expect(rows[0].totalUsd).toBeCloseTo(result.total_usd);
  expect(rows[0].totalUsd).toBeGreaterThan(0);
});

test('an adapter that throws writes one cost-ledger row (error-class abort)', async () => {
  const throwing = { async runAgent() { throw new Error('claude command failed'); } };
  await executeRun({ runId: 'run-err2', capUsd: 100, adapters: adapters(throwing), runsDir, logsDir });
  const rows = rowsFor('run-err2');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('auth_error'); // default classification for a thrown adapter error
});

test('sub-cent run cost is preserved as a raw float in the ledger (not rounded to 0)', async () => {
  const a = {
    'input-ai':   createStub({ status: 'OK', costUsd: 0.0019 }),
    'build-ai':   createStub({ status: 'ERROR', costUsd: 0 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
  await executeRun({ runId: 'run-sub', capUsd: 100, adapters: a, runsDir, logsDir });
  const rows = rowsFor('run-sub');
  expect(rows.length).toBe(1);
  expect(rows[0].totalUsd).toBeGreaterThan(0);
  expect(rows[0].totalUsd).toBeLessThan(0.01); // a fraction of a cent, not rounded away
});

test('a qa NO-OP abort writes one cost-ledger row (qa_no_op)', async () => {
  const a = {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'NO-OP', costUsd: 0 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
  await executeRun({ runId: 'run-noop', capUsd: 100, adapters: a, runsDir, logsDir });
  const rows = rowsFor('run-noop');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('qa_no_op');
});

test('an UNRECOGNIZED_SIGNAL abort writes one cost-ledger row', async () => {
  await executeRun({
    runId: 'run-unrecog', capUsd: 100,
    adapters: adapters(createStub({ status: 'UNRECOGNIZED_SIGNAL', costUsd: 0 })), runsDir, logsDir,
  });
  const rows = rowsFor('run-unrecog');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('unrecognized_signal');
});

test('an OK result with no reportFilePath writes one cost-ledger row (invalid_handover)', async () => {
  const noPath = {
    async runAgent() {
      return { reportFilePath: null, status: 'OK', envelopeStatus: 'READY', costEstimate: { provider: 'stub', tokens_in: 0, tokens_out: 0 } };
    },
  };
  await executeRun({ runId: 'run-nohandover', capUsd: 100, adapters: adapters(noPath), runsDir, logsDir });
  const rows = rowsFor('run-nohandover');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('invalid_handover');
});

test('a successful run still writes its terminal ledger rows exactly once (no double-write)', async () => {
  // OWNER_UAT is reached but the CLI writes the terminal row after UAT pass, so
  // executeRun alone should not have written an abort row for a clean run.
  const result = await executeRun({
    runId: 'run-ok', capUsd: 100,
    adapters: {
      'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
      'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
      'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
      'uat-create': createStub({ status: 'OK', costUsd: 0 }),
    },
    runsDir, logsDir,
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(rowsFor('run-ok').length).toBe(0); // no abort row for a clean run
});
