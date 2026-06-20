const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun, resumeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { readLedger } = require('../ledger');

let tmpDir, runsDir, logsDir;

beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-int-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY    = 'test-key';
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.OPENAI_API_KEY    = 'test-key';
  process.env.AAL_LOGS_DIR      = logsDir;
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.AAL_LOGS_DIR;
});

function okAdapters() {
  return {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
}

// REQ-006: happy path reaches OWNER_UAT
test('happy path: INIT -> OWNER_UAT, total cost 4', async () => {
  const result = await executeRun({ runId: 'run-001', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});

// Phase 09: OWNER_UAT exit is not a terminal ledger outcome by itself --
// the CLI writes the 'complete' entry after UAT pass, so executeRun alone
// reaching OWNER_UAT must not have written a ledger entry yet.
test('reaching OWNER_UAT does not yet write a ledger entry', async () => {
  await executeRun({ runId: 'run-001b', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  const entries = readLedger(runsDir);
  expect(entries.find(e => e.runId === 'run-001b')).toBeUndefined();
});

// REQ-006: cost cap breach aborts and writes snapshot
test('cost cap breach -> ABORTED + snapshot written', async () => {
  const result = await executeRun({ runId: 'run-002', capUsd: 0.5, adapters: okAdapters(), runsDir, logsDir });
  expect(result.state).toBe('ABORTED');
  const cp = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-002', 'snapshot.json'), 'utf8'));
  expect(cp.reason).toBe('cap_breach');
  expect(cp.runId).toBe('run-002');
  const entries = readLedger(runsDir);
  const entry = entries.find(e => e.runId === 'run-002');
  expect(entry).toBeDefined();
  expect(entry.outcome).toBe('cap_breach');
});

// Phase 10 Task 5: predictive cap pause -- pause BEFORE a phase whose estimate
// would breach the cap, so its cost is never spent (contrast with the reactive
// cap_breach which only halts AFTER the overspend).
test('predictive cap pause: stops before build, does not spend it', async () => {
  // cap 2.50; input spends 1; build per-phase estimate (costCap) 3 -> 1 + 3 > 2.5
  const agentSettings = { 'build-ai': { costCap: 3 } };
  const result = await executeRun({
    runId: 'run-pred', capUsd: 2.5, adapters: okAdapters(), runsDir, logsDir, agentSettings
  });
  expect(result.state).toBe('ABORTED');
  // build never ran -- only input's cost (1) recorded, not 1 + 2 = 3
  expect(result.total_usd).toBeCloseTo(1);
  const cp = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-pred', 'snapshot.json'), 'utf8'));
  expect(cp.reason).toBe('cap_would_exceed');
  expect(cp.state).toBe('BUILD_RUNNING');
  const entry = readLedger(runsDir).find(e => e.runId === 'run-pred');
  expect(entry.outcome).toBe('cap_would_exceed');
});

// Predictive pause stays OFF when no per-phase estimate is configured (backward
// compatible: existing runs that do not set agentSettings are unaffected).
test('no predictive pause without a configured per-phase estimate', async () => {
  const result = await executeRun({
    runId: 'run-nopred', capUsd: 100, adapters: okAdapters(), runsDir, logsDir
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});

// Per-phase estimates configured but comfortably under the cap -> run still
// completes (the predictive check must not pause a run it can afford).
test('configured per-phase estimates under cap do not pause the run', async () => {
  const agentSettings = {
    'input-ai': { costCap: 1 },
    'build-ai': { costCap: 3 },
    'qa-ai':    { costCap: 1 }
  };
  const result = await executeRun({
    runId: 'run-underclap', capUsd: 100, adapters: okAdapters(), runsDir, logsDir, agentSettings
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});

// REQ-006: resume from snapshot continues from last state
test('resume from ABORTED snapshot with raised cap reaches OWNER_UAT', async () => {
  await executeRun({ runId: 'run-003', capUsd: 0.5, adapters: okAdapters(), runsDir, logsDir });
  const result = await resumeRun({ runId: 'run-003', newCapUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
});

// REQ-010: cost-report.json emitted after run
test('cost-report.json written to runs/runId/', async () => {
  await executeRun({ runId: 'run-004', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  const report = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-004', 'cost-report.json'), 'utf8'));
  expect(report.runId).toBe('run-004');
  expect(report.total_usd).toBeCloseTo(4);
  expect(report.finalState).toBe('OWNER_UAT');
});

// REQ-010: daily rollup updated
test('_daily-cost.json updated after run', async () => {
  await executeRun({ runId: 'run-005', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  const rollup = JSON.parse(fs.readFileSync(path.join(runsDir, '_daily-cost.json'), 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  expect(rollup[today]).toBeGreaterThan(0);
});

// REQ-006: adapter ERROR transitions to ABORTED
test('adapter ERROR transitions to ABORTED', async () => {
  const adapters = {
    'input-ai':   createStub({ status: 'ERROR', costUsd: 0 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-006', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('ABORTED');
  const cp = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-006', 'snapshot.json'), 'utf8'));
  expect(cp.reason).toBe('adapter_error');
});

// REQ-011: UAT pass routing
test('advance OWNER_UAT + pass => PHASE_COMPLETE', () => {
  const { advance } = require('../states');
  expect(advance('OWNER_UAT', 'pass')).toBe('PHASE_COMPLETE');
});

// REQ-011: UAT fail routing
test('advance OWNER_UAT + fail => INPUT_RUNNING', () => {
  const { advance } = require('../states');
  expect(advance('OWNER_UAT', 'fail')).toBe('INPUT_RUNNING');
});

// Phase 06: UAT_RUNNING adapter is invoked on happy path
test('uat-create adapter invoked once on happy path', async () => {
  const uatStub = createStub({ status: 'OK', costUsd: 0 });
  const adapters = {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': uatStub
  };
  await executeRun({ runId: 'run-uat-01', capUsd: 100, adapters, runsDir, logsDir });
  expect(uatStub.callCount()).toBe(1);
});

// Bug #7: QA UNRECOGNIZED_SIGNAL must abort with reason='unrecognized_signal'
test('QA UNRECOGNIZED_SIGNAL aborts with reason unrecognized_signal', async () => {
  const qaAdapter = {
    async runAgent() {
      return {
        status: 'UNRECOGNIZED_SIGNAL',
        reportFilePath: null,
        envelopeStatus: null,
        costEstimate: null
      };
    }
  };
  const adapters = {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      qaAdapter,
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-unrecog', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('ABORTED');
  const cp = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-unrecog', 'snapshot.json'), 'utf8'));
  expect(cp.reason).toBe('unrecognized_signal');
});

// Sequenced adapter: reuses the shared stub (one per envelopeStatus) without mutating it,
// delegating per call so a RETURNED handover can be followed by a READY one.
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

test('QA RETURNED loops back to Input AI and the run continues without pausing', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const adapters = {
    'input-ai':   input,
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      makeSeq(['RETURNED', 'READY'], 0.5),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const logs = [];
  const logSpy = jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  const result = await executeRun({ runId: 'run-qa-ret', capUsd: 100, adapters, runsDir, logsDir });
  logSpy.mockRestore();

  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(2);
  expect(logs.some(l => l.includes('[AAL] PAUSED'))).toBe(false);
  expect(logs.some(l => l.includes('[AAL] LOOPBACK'))).toBe(true);

  const entries = readLedger(runsDir);
  const entry = entries.find(e => e.runId === 'run-qa-ret' && e.outcome === 'returned');
  expect(entry).toBeDefined();
});

// Build AI must NEVER abort: a Build ERROR returns to Input AI and the run
// continues to OWNER_UAT instead of ending in ABORTED.
function makeBuildStatusSeq(seq, costUsd) {
  let i = 0;
  const ok = createStub({ status: 'OK', costUsd });
  return {
    async runAgent(args) {
      const which = seq[Math.min(i, seq.length - 1)];
      i++;
      if (which === 'ERROR') {
        return {
          reportFilePath: null,
          status: 'ERROR',
          envelopeStatus: null,
          costEstimate: { provider: 'stub', tokens_in: Math.round(costUsd * 100000), tokens_out: 0, raw: {} }
        };
      }
      return ok.runAgent(args);
    },
    callCount() { return i; }
  };
}

test('build ERROR returns to Input AI and the run reaches OWNER_UAT (never ABORTED)', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const adapters = {
    'input-ai':   input,
    'build-ai':   makeBuildStatusSeq(['ERROR', 'OK'], 2),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const logs = [];
  const logSpy = jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  const result = await executeRun({ runId: 'run-build-ret', capUsd: 100, adapters, runsDir, logsDir });
  logSpy.mockRestore();

  expect(result.state).toBe('OWNER_UAT');
  expect(result.state).not.toBe('ABORTED');
  expect(input.callCount()).toBe(2);
  expect(logs.some(l => l.includes('[AAL] BUILD-RETURN'))).toBe(true);
  expect(logs.some(l => l.includes('[AAL] PAUSED'))).toBe(false);

  const entries = readLedger(runsDir);
  expect(entries.find(e => e.runId === 'run-build-ret' && e.outcome === 'build_returned')).toBeDefined();

  const snap = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-build-ret', 'snapshot.json'), 'utf8'));
  expect(snap.reason).toBe('returned');
});

test('build returning twice still recovers (no abort, escalation message)', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const adapters = {
    'input-ai':   input,
    'build-ai':   makeBuildStatusSeq(['ERROR', 'ERROR', 'OK'], 1),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-build-ret2', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(3);
});

// A GENUINE auth error pauses the run resumably (relogin), with the running
// state preserved in the snapshot -- it does NOT loop back to Input AI.
test('genuine build auth error pauses the run (resumable), does not loop back', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const authThrower = { async runAgent() { const e = new Error('Invalid x-api-key'); e.status = 401; throw e; } };
  const adapters = {
    'input-ai':   input,
    'build-ai':   authThrower,
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const logs = [];
  const logSpy = jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  const result = await executeRun({ runId: 'run-auth', capUsd: 100, adapters, runsDir, logsDir });
  logSpy.mockRestore();

  expect(result.state).toBe('ABORTED');
  expect(input.callCount()).toBe(1); // did NOT loop back to Input AI
  expect(logs.some(l => l.includes('[AAL] PAUSED') && l.includes('(auth)'))).toBe(true);

  const snap = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-auth', 'snapshot.json'), 'utf8'));
  expect(snap.reason).toBe('auth_error');
  expect(snap.state).toBe('BUILD_RUNNING'); // resumable: re-enters build after relogin

  const notif = fs.readFileSync(path.join(runsDir, 'run-auth', 'notification.txt'), 'utf8');
  expect(notif).toMatch(/re-?authenticate|claude login/i);
  expect(notif).toContain('--resume run-auth');

  const entry = readLedger(runsDir).find(e => e.runId === 'run-auth');
  expect(entry.outcome).toBe('auth_error');
});

// A NON-auth Build failure (the real run-1781978128726 case) must still loop
// back to Input AI -- the pause is reserved for genuine auth errors only.
test('non-auth build throw still loops back to Input AI (not paused)', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  let buildCalls = 0;
  const cliFailThenOk = {
    async runAgent(args) {
      buildCalls++;
      if (buildCalls === 1) throw new Error('Command failed: claude -p ... no stdin data received in 3s');
      return createStub({ status: 'OK', costUsd: 2 }).runAgent(args);
    }
  };
  const adapters = {
    'input-ai':   input,
    'build-ai':   cliFailThenOk,
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-cli', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(2); // looped back once
  const entry = readLedger(runsDir).find(e => e.runId === 'run-cli' && e.outcome === 'build_returned');
  expect(entry).toBeDefined();
});

// After re-authentication, resuming the paused run completes.
test('resume after an auth pause reaches OWNER_UAT', async () => {
  const authThrower = { async runAgent() { const e = new Error('OAuth token has expired'); throw e; } };
  await executeRun({
    runId: 'run-auth-res', capUsd: 100,
    adapters: { 'input-ai': createStub({ status: 'OK', costUsd: 1 }), 'build-ai': authThrower,
                'qa-ai': createStub({ status: 'OK', costUsd: 1 }), 'uat-create': createStub({ status: 'OK', costUsd: 0 }) },
    runsDir, logsDir
  });
  const result = await resumeRun({
    runId: 'run-auth-res', newCapUsd: 100,
    adapters: { 'input-ai': createStub({ status: 'OK', costUsd: 1 }), 'build-ai': createStub({ status: 'OK', costUsd: 2 }),
                'qa-ai': createStub({ status: 'OK', costUsd: 1 }), 'uat-create': createStub({ status: 'OK', costUsd: 0 }) },
    runsDir, logsDir
  });
  expect(result.state).toBe('OWNER_UAT');
});
