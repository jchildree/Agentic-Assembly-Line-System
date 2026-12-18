'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const legacy = require('../../wallet');
const { createFileBackend } = require('../../storage/file-backend');
const { createTenantContext } = require('../../tenant-scope');

const acme = createTenantContext('acme');
let dir;
let runsDir;
let storePath;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-backend-specifics-'));
  runsDir = path.join(dir, 'runs');
  storePath = path.join(dir, 'tenant-store.json');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('file backend: legacy USD rows and micro rows', () => {
  test('balanceOf folds legacy USD rows written by wallet.js with new micro rows', async () => {
    legacy.creditWallet(runsDir, acme, { amountUsd: 12.5, stripeRef: 'pi_legacy', idemKey: 'legacy-1' });
    legacy.debitWallet(
      runsDir,
      acme,
      { idemKey: 'k1', provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1, runId: 'r0' },
      1.5
    );
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    await backend.ledger.creditWallet(acme, { amountMicros: 500000, idemKey: 'micro-1' });
    expect(await backend.ledger.balanceOf(acme)).toBe(11500000);
    expect(await backend.ledger.hasSufficientBalance(acme, 11500000)).toBe(true);
  });

  test('new credits are stored as integer amount_micros', async () => {
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    await backend.ledger.creditWallet(acme, { amountMicros: 250000, idemKey: 'int-1' });
    const row = (await backend.ledger.readLedger(acme)).find(r => r.idem_key === 'int-1');
    expect(row.amount_micros).toBe(250000);
    expect(Number.isSafeInteger(row.amount_micros)).toBe(true);
  });
});

describe('file backend: locking', () => {
  test('a fresh foreign lock blocks writes until the timeout', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 50,
      lockStaleMs: 60000,
    });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, '');
    await expect(
      backend.ledger.creditWallet(acme, { amountMicros: 1, idemKey: 'blocked' })
    ).rejects.toThrow(/lock timeout/);
    expect(fs.existsSync(lockFile)).toBe(true);
    fs.rmSync(lockFile, { force: true });
  });

  test('a stale lock is reclaimed and the write succeeds', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 2000,
      lockStaleMs: 1000,
    });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, '');
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lockFile, old, old);
    const result = await backend.ledger.creditWallet(acme, { amountMicros: 1, idemKey: 'stale' });
    expect(result).toEqual({ balanceMicros: 1 });
    expect(fs.existsSync(lockFile)).toBe(false);
  });

  test('the lock is released after a successful write and after a rejected one', async () => {
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'ok' });
    expect(fs.existsSync(lockFile)).toBe(false);
    await expect(
      backend.ledger.creditWallet(acme, { amountMicros: -5, idemKey: 'neg' })
    ).rejects.toThrow();
    expect(fs.existsSync(lockFile)).toBe(false);
  });

  test('tenant-store writes use the store directory lock, not the tenant lock', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 50,
      lockStaleMs: 60000,
    });
    const storeLock = path.join(dir, '.write.lock');
    fs.writeFileSync(storeLock, '');
    await expect(backend.tenants.upsertStripeCustomer(acme, 'cus_locked')).rejects.toThrow(/lock timeout/);
    fs.rmSync(storeLock, { force: true });
    await backend.tenants.upsertStripeCustomer(acme, 'cus_locked');
    expect((await backend.tenants.resolveTenantByStripeCustomer('cus_locked')).tenantId).toBe('acme');
  });
});

describe('file backend: construction', () => {
  test('requires runsDir and tenantStorePath', () => {
    expect(() => createFileBackend({ tenantStorePath: storePath })).toThrow(/runsDir/);
    expect(() => createFileBackend({ runsDir })).toThrow(/tenantStorePath/);
  });
});
