'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createServices } = require('../services');
const { createTenantContext } = require('../tenant-scope');
const { writeSnapshot } = require('../snapshot');
const { makeFileStore } = require('./helpers/store-fixture');

const tenant = createTenantContext('tenant-a');

async function setup(config = {}, extra = {}) {
  const { store, dir: runsDir } = await makeFileStore('aal-svc-');
  const services = createServices({ runsDir, store, config, ...extra });
  return { services, store, runsDir };
}

test('getWallet derives balance and runs-remaining from the store', async () => {
  const { services, store } = await setup({ fleetDefaultRunCost: 5 });
  await store.ledger.creditWallet(tenant, { amountMicros: 20000000, idemKey: 'seed-1' });

  const wallet = await services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(20);
  expect(wallet.avgRunCostUsd).toBe(5);
  expect(wallet.runsRemaining).toBe(4);
});

test('getWallet averages run cost from micro-native debit rows', async () => {
  const { services, store } = await setup({ fleetDefaultRunCost: 5 });
  await store.ledger.creditWallet(tenant, { amountMicros: 10000000, idemKey: 'seed-2' });
  await store.ledger.debitWallet(tenant, {
    idemKey: 'run-a:build:1', runId: 'run-a', providerCostMicros: 1000000, marginMultiplier: 1,
  });
  const wallet = await services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(9);
  expect(wallet.avgRunCostUsd).toBe(1);
  expect(wallet.runsRemaining).toBe(9);
});

test('getWallet without a store is a 503, not a crash', async () => {
  const services = createServices({ runsDir: 'r' });
  await expect(services.getWallet(tenant)).rejects.toMatchObject({ status: 503 });
});

test('createTopUp rejects below the minimum top-up', async () => {
  const { services } = await setup({ minTopUpUsd: 5 });
  await expect(services.createTopUp(tenant, { amountUsd: 1 })).rejects.toThrow(/minimum top-up/);
});

test('listRuns and getRun read tenant-scoped snapshots', async () => {
  const { services, runsDir } = await setup();
  const scoped = path.join(runsDir, tenant.tenantId);
  writeSnapshot(scoped, 'run-1', { state: 'BUILD_RUNNING', totalCostUsd: 1, reason: null });

  expect(services.listRuns(tenant).runs).toEqual([
    { runId: 'run-1', state: 'BUILD_RUNNING', reason: null },
  ]);
  expect(services.getRun(tenant, 'run-1').found).toBe(true);
  expect(services.getRun(tenant, 'missing').found).toBe(false);
});

test('getRun/listRuns fall back to cost-report finalState for a snapshot-less completed run', async () => {
  const { services, runsDir } = await setup();
  const runDir = path.join(runsDir, tenant.tenantId, 'run-done');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(
    path.join(runDir, 'cost-report.json'),
    JSON.stringify({ runId: 'run-done', finalState: 'OWNER_UAT', total_usd: 0.06 })
  );

  const got = services.getRun(tenant, 'run-done');
  expect(got.found).toBe(true);
  expect(got.state).toBe('OWNER_UAT');
  expect(got.totalUsd).toBeCloseTo(0.06);
  expect(services.listRuns(tenant).runs).toEqual([
    { runId: 'run-done', state: 'OWNER_UAT', reason: null, totalUsd: 0.06 },
  ]);
});

test('startRun fires the injected executor with the base runsDir, tenantContext and store and returns a runId', async () => {
  let received = null;
  const runExecutor = async (args) => { received = args; };
  const { services, store, runsDir } = await setup(
    { defaultCapUsd: 7, requireBalance: false },
    { runExecutor, idGen: () => 'run-fixed' }
  );

  const out = await services.startRun(tenant, { prompt: 'build X' });
  expect(out.runId).toBe('run-fixed');
  expect(out.capUsd).toBe(7);
  await new Promise(r => setImmediate(r));
  expect(received.runsDir).toBe(runsDir);
  expect(received.tenantContext).toBe(tenant);
  expect(received.store).toBe(store);
});

test('startRun holds the cap against the store balance (402 when short, ok when equal)', async () => {
  const { services, store } = await setup(
    { defaultCapUsd: 5 },
    { runExecutor: jest.fn(async () => {}), idGen: () => 'run-cap' }
  );
  await expect(services.startRun(tenant, {})).rejects.toMatchObject({ status: 402 });
  await store.ledger.creditWallet(tenant, { amountMicros: 5000000, idemKey: 'seed-cap' });
  expect((await services.startRun(tenant, {})).runId).toBe('run-cap');
});

test('startRun validation errors still reject before any balance read', async () => {
  const { services } = await setup({}, { runExecutor: jest.fn() });
  await expect(services.startRun(tenant, { prompt: { a: 1 } })).rejects.toMatchObject({ status: 400 });
  await expect(services.startRun(tenant, { capUsd: -1 })).rejects.toMatchObject({ status: 400 });
});

test('getWallet reports the balance to onBalance and still returns the wallet', async () => {
  const seen = [];
  const { services, store } = await setup(
    { fleetDefaultRunCost: 5 },
    { onBalance: (tenantId, balanceUsd) => seen.push([tenantId, balanceUsd]) }
  );
  await store.ledger.creditWallet(tenant, { amountMicros: 3000000, idemKey: 'seed-onbalance' });
  const wallet = await services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(3);
  expect(seen).toEqual([['tenant-a', 3]]);
});

test('getWallet is not broken by a throwing onBalance callback', async () => {
  const { services, store } = await setup(
    { fleetDefaultRunCost: 5 },
    { onBalance: () => { throw new Error('alert sink down'); } }
  );
  await store.ledger.creditWallet(tenant, { amountMicros: 3000000, idemKey: 'seed-onbalance-throw' });
  expect((await services.getWallet(tenant)).balanceUsd).toBe(3);
});
