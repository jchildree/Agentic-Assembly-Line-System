'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createServices } = require('../services');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet } = require('../wallet');
const { writeSnapshot } = require('../snapshot');

function tmpRunsDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aal-svc-'));
}

const tenant = createTenantContext('tenant-a');

test('getWallet derives balance and runs-remaining from the tenant ledger', () => {
  const runsDir = tmpRunsDir();
  creditWallet(runsDir, tenant, { amountUsd: 20, idemKey: 'seed-1' });
  const services = createServices({ runsDir, config: { fleetDefaultRunCost: 5 } });

  const wallet = services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(20);
  expect(wallet.runsRemaining).toBe(4);
});

test('createTopUp rejects below the minimum top-up', async () => {
  const runsDir = tmpRunsDir();
  const services = createServices({ runsDir, config: { minTopUpUsd: 5 } });
  await expect(services.createTopUp(tenant, { amountUsd: 1 })).rejects.toThrow(/minimum top-up/);
});

test('createTopUp calls the Stripe adapter for the mapped customer', async () => {
  const runsDir = tmpRunsDir();
  const calls = [];
  const stripeAdapter = { createTopUp: (args) => { calls.push(args); return { id: 'pi_1' }; } };
  const tenantStore = { customerIdFor: () => 'cus_123' };
  const services = createServices({
    runsDir,
    config: { minTopUpUsd: 5 },
    stripeAdapter,
    tenantStore,
  });

  const out = await services.createTopUp(tenant, { amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  expect(out.id).toBe('pi_1');
  expect(calls[0].customerId).toBe('cus_123');
  expect(calls[0].amountUsd).toBe(10);
});

test('createTopUp awaits an async customer lookup (no Promise leak to Stripe)', async () => {
  const runsDir = tmpRunsDir();
  const stripeAdapter = { createTopUp: jest.fn(async () => ({ id: 'pi_1' })) };
  const tenantStore = { customerIdFor: async () => 'cus_async' };
  const services = createServices({ runsDir, config: { minTopUpUsd: 5 }, stripeAdapter, tenantStore });
  await services.createTopUp({ tenantId: 'acme' }, { amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  expect(stripeAdapter.createTopUp).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cus_async' }));
  expect(typeof stripeAdapter.createTopUp.mock.calls[0][0].customerId).toBe('string');
});

test('listRuns and getRun read tenant-scoped snapshots', () => {
  const runsDir = tmpRunsDir();
  const scoped = path.join(runsDir, tenant.tenantId);
  writeSnapshot(scoped, 'run-1', { state: 'BUILD_RUNNING', totalCostUsd: 1, reason: null });
  const services = createServices({ runsDir });

  expect(services.listRuns(tenant).runs).toEqual([
    { runId: 'run-1', state: 'BUILD_RUNNING', reason: null },
  ]);
  expect(services.getRun(tenant, 'run-1').found).toBe(true);
  expect(services.getRun(tenant, 'missing').found).toBe(false);
});

test('getRun/listRuns fall back to cost-report finalState for a snapshot-less completed run', () => {
  const runsDir = tmpRunsDir();
  const scoped = path.join(runsDir, tenant.tenantId);
  const runDir = path.join(scoped, 'run-done');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(
    path.join(runDir, 'cost-report.json'),
    JSON.stringify({ runId: 'run-done', finalState: 'OWNER_UAT', total_usd: 0.06 })
  );
  const services = createServices({ runsDir });

  const got = services.getRun(tenant, 'run-done');
  expect(got.found).toBe(true);
  expect(got.state).toBe('OWNER_UAT');
  expect(got.totalUsd).toBeCloseTo(0.06);
  expect(services.listRuns(tenant).runs).toEqual([
    { runId: 'run-done', state: 'OWNER_UAT', reason: null, totalUsd: 0.06 },
  ]);
});

test('startRun fires the injected executor with the base runsDir + tenantContext (executor owns scoping) and returns a runId', async () => {
  const runsDir = tmpRunsDir();
  let received = null;
  const runExecutor = async (args) => { received = args; };
  const services = createServices({
    runsDir,
    config: { defaultCapUsd: 7, requireBalance: false },
    runExecutor,
    idGen: () => 'run-fixed',
  });

  const out = services.startRun(tenant, { prompt: 'build X' });
  expect(out.runId).toBe('run-fixed');
  expect(out.capUsd).toBe(7);
  await new Promise(r => setImmediate(r));
  expect(received.runsDir).toBe(runsDir);
  expect(received.tenantContext).toBe(tenant);
});

test('getWallet reports the balance to onBalance and still returns the wallet', () => {
  const runsDir = tmpRunsDir();
  creditWallet(runsDir, tenant, { amountUsd: 3, idemKey: 'seed-onbalance' });
  const seen = [];
  const services = createServices({
    runsDir,
    config: { fleetDefaultRunCost: 5 },
    onBalance: (tenantId, balanceUsd) => seen.push([tenantId, balanceUsd]),
  });
  const wallet = services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(3);
  expect(seen).toEqual([['tenant-a', 3]]);
});

test('getWallet is not broken by a throwing onBalance callback', () => {
  const runsDir = tmpRunsDir();
  creditWallet(runsDir, tenant, { amountUsd: 3, idemKey: 'seed-onbalance-throw' });
  const services = createServices({
    runsDir,
    config: { fleetDefaultRunCost: 5 },
    onBalance: () => { throw new Error('alert sink down'); },
  });
  expect(services.getWallet(tenant).balanceUsd).toBe(3);
});
