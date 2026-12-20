const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, balanceOf } = require('../wallet');
const { loadSnapshot } = require('../run-recovery');

let tmpDir, runsDir, logsDir;
beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tenant-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
});

function okAdapters() {
  return {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
}

test('A: passing a tenantContext (no walletConfig) does not change the run outcome', async () => {
  const tenantContext = createTenantContext('tenant-a');
  const result = await executeRun({
    runId: 'run-a01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir, tenantContext
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});

test('B: each phase debits the tenant wallet at provider cost x margin', async () => {
  const tenantContext = createTenantContext('tenant-b');
  // Seed the wallet so the balance is observable.
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-b' });

  const result = await executeRun({
    runId: 'run-b01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext, walletConfig: { marginMultiplier: 1.5 }
  });

  expect(result.state).toBe('OWNER_UAT');
  // Provider cost across phases = 1 + 2 + 1 + 0 = 4; marked up x1.5 = 6.
  // Balance = 100 - 6 = 94.
  expect(balanceOf(runsDir, tenantContext)).toBeCloseTo(94);
});

test('B: no tenantContext means no debit (legacy run, wallet untouched)', async () => {
  const tenantContext = createTenantContext('tenant-b2');
  creditWallet(runsDir, tenantContext, { amountUsd: 10, idemKey: 'seed-b2' });
  await executeRun({ runId: 'run-b02', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  expect(balanceOf(runsDir, tenantContext)).toBeCloseTo(10);
});

test('C: a phase whose estimate would breach the daily ceiling pauses before spending', async () => {
  const tenantContext = createTenantContext('tenant-c');
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-c' });

  const result = await executeRun({
    runId: 'run-c01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext,
    walletConfig: { marginMultiplier: 1, dailyCeilingUsd: 0.5 },
    agentSettings: { 'input-ai': { costCap: 1 } }, // estimate 1 > ceiling 0.5
    now: () => '2026-06-18T10:00:00Z'
  });

  // Paused before the first phase: nothing spent, run aborted at the boundary.
  expect(result.state).toBe('ABORTED');
  expect(result.total_usd).toBeCloseTo(0);
  const snap = loadSnapshot(path.join(runsDir, tenantContext.tenantId), 'run-c01');
  expect(snap.reason).toBe('daily_ceiling_exceeded');
});

test('D: run artifacts and wallet ledger are scoped once -- no nested tenant/tenant dir', async () => {
  const tenantContext = createTenantContext('tenant-d');
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-d' });

  await executeRun({
    runId: 'run-d01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext, walletConfig: { marginMultiplier: 1.5 }
  });

  const scoped = path.join(runsDir, 'tenant-d');
  expect(fs.existsSync(path.join(scoped, 'run-d01'))).toBe(true);
  expect(fs.existsSync(path.join(scoped, 'tenant-d'))).toBe(false);
  // Wallet debit reduced the same ledger balanceOf reads (not a double-scoped copy).
  expect(balanceOf(runsDir, tenantContext)).toBeCloseTo(94);
});

test('C: within the daily ceiling, the run proceeds normally', async () => {
  const tenantContext = createTenantContext('tenant-c2');
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-c2' });
  const result = await executeRun({
    runId: 'run-c02', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext,
    walletConfig: { marginMultiplier: 1, dailyCeilingUsd: 100 },
    agentSettings: { 'input-ai': { costCap: 1 } },
    now: () => '2026-06-18T10:00:00Z'
  });
  expect(result.state).toBe('OWNER_UAT');
});

describe('debit idempotency keys through executeRun', () => {
  const { resumeRun } = require('../index');
  const { readTenantLedger } = require('../tenant-ledger');
  const debitsOf = (ctx, runId) =>
    readTenantLedger(runsDir, ctx).filter(r => r.kind === 'debit' && r.run_id === runId);

  test('each phase debits once with distinct run-prefixed keys', async () => {
    const ctx = createTenantContext('idem-a');
    creditWallet(runsDir, ctx, { amountUsd: 50, idemKey: 'seed' });
    await executeRun({
      runId: 'run-k1', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig: { marginMultiplier: 1 }
    });
    const keys = debitsOf(ctx, 'run-k1').map(r => r.idem_key);
    expect(keys).toEqual([
      'run-k1:input-ai:1', 'run-k1:build-ai:1', 'run-k1:qa-ai:1', 'run-k1:uat-create:1'
    ]);
  });

  test('a run paused by the cap after build-ai debits build-ai once even though resume re-executes it', async () => {
    const ctx = createTenantContext('idem-b');
    creditWallet(runsDir, ctx, { amountUsd: 50, idemKey: 'seed' });
    const walletConfig = { marginMultiplier: 1 };
    const first = await executeRun({
      runId: 'run-k2', capUsd: 3, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig
    });
    expect(first.state).toBe('ABORTED');
    const snap = loadSnapshot(path.join(runsDir, ctx.tenantId), 'run-k2');
    expect(snap.reason).toBe('cap_breach');
    expect(debitsOf(ctx, 'run-k2').map(r => r.idem_key)).toEqual(['run-k2:input-ai:1', 'run-k2:build-ai:1']);
    const balanceBefore = balanceOf(runsDir, ctx);

    await resumeRun({
      runId: 'run-k2', newCapUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig
    });
    const keys = debitsOf(ctx, 'run-k2').map(r => r.idem_key);
    expect(keys.filter(k => k.startsWith('run-k2:build-ai:'))).toEqual(['run-k2:build-ai:1']);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('run-k2:qa-ai:1');
    expect(balanceOf(runsDir, ctx)).toBeLessThan(balanceBefore);
  });
});
