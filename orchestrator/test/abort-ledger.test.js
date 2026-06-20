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

// Build AI never aborts: each Build failure mode below loops back to Input AI
// (one 'build_returned' ledger row) instead of writing an abort row. A
// fail-once-then-OK sequenced adapter lets the run converge to OWNER_UAT;
// without that it would loop input->build until the cost cap (the backstop).
function buildSeq(behaviors, okCostUsd) {
  let i = 0;
  const ok = createStub({ status: 'OK', costUsd: okCostUsd });
  return {
    async runAgent(args) {
      const which = behaviors[Math.min(i, behaviors.length - 1)];
      i++;
      if (which === 'throw') throw new Error('claude command failed');
      if (which === 'no-path') {
        return { reportFilePath: null, status: 'OK', envelopeStatus: 'READY', costEstimate: { provider: 'stub', tokens_in: 0, tokens_out: 0 } };
      }
      if (which !== 'OK') {
        return { reportFilePath: null, status: which, envelopeStatus: null, costEstimate: { provider: 'stub', tokens_in: 0, tokens_out: 0 } };
      }
      return ok.runAgent(args);
    },
  };
}

test('a build ERROR loops back to Input AI (build_returned, no abort row)', async () => {
  const result = await executeRun({
    runId: 'run-err1', capUsd: 100, adapters: adapters(buildSeq(['ERROR', 'OK'], 2)), runsDir, logsDir,
  });
  expect(result.state).toBe('OWNER_UAT');
  const rows = rowsFor('run-err1');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('build_returned');
  expect(rows.some(r => r.outcome === 'adapter_error')).toBe(false);
});

test('a build adapter that throws loops back (build_returned, no abort row)', async () => {
  const result = await executeRun({
    runId: 'run-err2', capUsd: 100, adapters: adapters(buildSeq(['throw', 'OK'], 2)), runsDir, logsDir,
  });
  expect(result.state).toBe('OWNER_UAT');
  const rows = rowsFor('run-err2');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('build_returned');
});

test('build loopback ledger row carries the raw float run cost (sub-cent not rounded to 0)', async () => {
  const a = {
    'input-ai':   createStub({ status: 'OK', costUsd: 0.0019 }),
    'build-ai':   buildSeq(['ERROR', 'OK'], 0),
    'qa-ai':      createStub({ status: 'OK', costUsd: 0 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
  await executeRun({ runId: 'run-sub', capUsd: 100, adapters: a, runsDir, logsDir });
  const rows = rowsFor('run-sub');
  const returned = rows.find(r => r.outcome === 'build_returned');
  expect(returned).toBeDefined();
  expect(returned.totalUsd).toBeGreaterThan(0);
  expect(returned.totalUsd).toBeLessThan(0.01); // a fraction of a cent, not rounded away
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

test('a build UNRECOGNIZED_SIGNAL loops back (build_returned, no abort row)', async () => {
  const result = await executeRun({
    runId: 'run-unrecog', capUsd: 100,
    adapters: adapters(buildSeq(['UNRECOGNIZED_SIGNAL', 'OK'], 2)), runsDir, logsDir,
  });
  expect(result.state).toBe('OWNER_UAT');
  const rows = rowsFor('run-unrecog');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('build_returned');
});

test('a build OK result with no reportFilePath loops back (build_returned, no abort row)', async () => {
  const result = await executeRun({
    runId: 'run-nohandover', capUsd: 100, adapters: adapters(buildSeq(['no-path', 'OK'], 2)), runsDir, logsDir,
  });
  expect(result.state).toBe('OWNER_UAT');
  const rows = rowsFor('run-nohandover');
  expect(rows.length).toBe(1);
  expect(rows[0].outcome).toBe('build_returned');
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
