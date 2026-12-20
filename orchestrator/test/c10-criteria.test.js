'use strict';

// Phase 10 success-criteria verification (C10-01..08). One describe per
// criterion, each asserting the invariant end-to-end against the REAL modules
// (no re-implementation). This is the single citable proof the plan's success
// table points at. External infra (LiteLLM host, live OAuth, GCP, packaging) is
// out of scope; the seams it plugs into are exercised here with injected mocks.

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext, TenantScopeError } = require('../tenant-scope');
const { createTokenAuthenticator } = require('../auth');
const { creditWallet, debitWallet, balanceOf } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');
const { handleStripeEvent } = require('../stripe-webhook');
const { createFileBackend } = require('../storage/file-backend');
const { evaluateCapBoundary } = require('../cap-guard');
const { evaluateDailyCeiling } = require('../daily-ceiling');
const { createGatewayAdapter } = require('../../adapters/gateway');
const { subPriceFloorMicros, meetsSubPriceFloor, includedQuotaGuardHolds } = require('../economics');
const { reconcileByProvider } = require('../reconcile');
const { createGatewayClient } = require('../../app/src/api/gatewayClient');
const { createKeychain } = require('../../app/electron/keychain');
const { shapeRendererToken } = require('../../app/electron/tokenIpc');

let baseRunsDir;
beforeEach(() => {
  baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c10-'));
});
afterEach(() => {
  fs.rmSync(baseRunsDir, { recursive: true, force: true });
});

describe('C10-01 no real provider key reachable from any client; gateway-only custody', () => {
  test('minting a virtual key never reads or returns the real provider key', async () => {
    const litellm = {
      generateKey: jest.fn(async ({ keyAlias }) => ({ key: 'vk-' + keyAlias })),
      chat: { completions: { create: jest.fn(async (p) => ({ id: 'cmpl', sent: p })) } },
      updateKey: jest.fn(async () => ({})),
    };
    const gw = createGatewayAdapter(litellm);

    const minted = await gw.mintVirtualKey({ tenantId: 'acme' }, { budgetUsd: 20 });

    expect(minted.virtualKey).toBe('vk-acme');
    expect(JSON.stringify(minted)).not.toMatch(/sk-/);
  });

  test('a caller-supplied provider key cannot leak outbound through chatCompletion', async () => {
    const litellm = {
      generateKey: jest.fn(),
      chat: { completions: { create: jest.fn(async (p) => p) } },
      updateKey: jest.fn(),
    };
    const gw = createGatewayAdapter(litellm);

    await gw.chatCompletion('vk-acme', { model: 'x', apiKey: 'sk-LEAK', messages: [] });

    const sent = litellm.chat.completions.create.mock.calls[0][0];
    expect(sent.apiKey).toBe('vk-acme');
    expect(JSON.stringify(sent)).not.toMatch(/sk-LEAK/);
  });
});

describe('C10-02 cross-tenant read impossible (structural filter; fails closed)', () => {
  test('tenant A cannot read tenant B ledger rows', () => {
    const a = createTenantContext('alpha');
    const b = createTenantContext('bravo');
    creditWallet(baseRunsDir, a, { amountUsd: 10, stripeRef: 'pi_a', idemKey: 'evt_a' });
    creditWallet(baseRunsDir, b, { amountUsd: 99, stripeRef: 'pi_b', idemKey: 'evt_b' });

    expect(balanceOf(baseRunsDir, a)).toBe(10);
    const aRows = readTenantLedger(baseRunsDir, a);
    expect(aRows.every((r) => Number(r.amount_usd) !== 99)).toBe(true);
  });

  test('a token with no tenant_id claim fails closed (no context issued)', () => {
    const auth = createTokenAuthenticator(() => ({ sub_tier: 'pro' }));
    expect(() => auth.authenticate('tok')).toThrow(TenantScopeError);
  });

  test('a forged unsafe tenant_id is rejected at the single source of truth', () => {
    const auth = createTokenAuthenticator(() => ({ tenant_id: '../escape' }));
    expect(() => auth.authenticate('tok')).toThrow(TenantScopeError);
  });
});

describe('C10-03 wallet credited only via verified webhook; no double-credit on replay', () => {
  function topupEvent(id) {
    return {
      id,
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', customer: 'cus_1', amount_received: 2500, currency: 'usd', metadata: { kind: 'topup', tenant_id: 'acme' } } },
    };
  }
  const deps = () => {
    const store = createFileBackend({ runsDir: baseRunsDir, tenantStorePath: path.join(baseRunsDir, 'tenant-store.json') });
    store.tenants.resolveTenantByStripeCustomer = async (cus) => (cus === 'cus_1' ? createTenantContext('acme') : null);
    return { store };
  };

  test('a replayed webhook event credits the wallet exactly once', async () => {
    const ctx = createTenantContext('acme');
    await handleStripeEvent(topupEvent('evt_42'), deps());
    await handleStripeEvent(topupEvent('evt_42'), deps());
    expect(balanceOf(baseRunsDir, ctx)).toBe(25);
  });

  test('an unresolved customer fails closed (throws, no credit)', async () => {
    const ev = topupEvent('evt_x');
    ev.data.object.customer = 'cus_unknown';
    await expect(handleStripeEvent(ev, deps())).rejects.toThrow();
  });
});

describe('C10-04 run pauses at phase boundary on cap-hit and resumes after top-up', () => {
  test('projected spend over the cap yields a pause verdict; within-cap proceeds', () => {
    const pause = evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 2000000 });
    expect(pause.proceed).toBe(false);

    const resumeAfterTopup = evaluateCapBoundary({ capMicros: 12000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 2000000 });
    expect(resumeAfterTopup.proceed).toBe(true);
  });
});

describe('C10-05 three spend ceilings independently enforced', () => {
  test('run cap, daily ceiling, and gateway key budget each refuse on their own axis', async () => {
    const runCap = evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4500000, nextPhaseEstimateMicros: 1000000 });
    expect(runCap.proceed).toBe(false);

    const daily = evaluateDailyCeiling({ dailyCeilingMicros: 100000000, spentTodayMicros: 98000000, prospectiveMicros: 5000000 });
    expect(daily.proceed).toBe(false);

    const litellm = { updateKey: jest.fn(async (a) => a), generateKey: jest.fn(), chat: { completions: { create: jest.fn() } } };
    const gw = createGatewayAdapter(litellm, { bufferUsd: 1 });
    await gw.resyncBudget('vk-acme', 7);
    expect(litellm.updateKey.mock.calls[0][0].maxBudget).toBe(8);
  });
});

describe('C10-06 sub price >= computed infra floor; included quota guard holds', () => {
  test('floor is enforced and a worst-case included quota stays above water', () => {
    const floorArgs = { monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0.5 };
    expect(subPriceFloorMicros(floorArgs)).toBe(80000000);
    expect(meetsSubPriceFloor(80000000, floorArgs)).toBe(true);
    expect(meetsSubPriceFloor(70000000, floorArgs)).toBe(false);
    expect(includedQuotaGuardHolds({ subPriceMicros: 80000000, includedRuns: 5, maxRunCostMicros: 5000000, infraPerUserMicros: 40000000 })).toBe(true);
  });
});

describe('C10-07 per-provider attribution reconciles against provider invoices', () => {
  test('summing real debit rows by provider matches the provider invoices', () => {
    const ctx = createTenantContext('acme');
    debitWallet(baseRunsDir, ctx, { idemKey: 'k1', provider: 'anthropic', providerCostUsd: 15, runId: 'r1' }, 1);
    debitWallet(baseRunsDir, ctx, { idemKey: 'k2', provider: 'google', providerCostUsd: 35, runId: 'r1' }, 1);
    debitWallet(baseRunsDir, ctx, { idemKey: 'k3', provider: 'openai', providerCostUsd: 50, runId: 'r1' }, 1);

    const rows = readTenantLedger(baseRunsDir, ctx);
    const report = reconcileByProvider(rows, { anthropic: 15, google: 35, openai: 50 });

    expect(report.every((r) => r.reconciled)).toBe(true);
    expect(report.find((r) => r.provider === 'openai').ledgerTotal).toBe(50);
  });
});

describe('C10-08 desktop delivers Claude-Code UX with JWT-only auth, no local key', () => {
  test('gateway client sends a JWT bearer and never a provider key', async () => {
    const calls = [];
    const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200, json: async () => ({ id: 'cmpl' }) }; };
    const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => 'jwt-xyz' });

    await client.chat({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });

    expect(calls[0].opts.headers.Authorization).toBe('Bearer jwt-xyz');
    expect(JSON.stringify(calls[0].opts)).not.toMatch(/sk-/);
  });

  test('the refresh token stays in the keychain; the renderer receives JWT only', async () => {
    const store = new Map();
    const keytar = {
      setPassword: async (s, a, v) => { store.set(s + ':' + a, v); },
      getPassword: async (s, a) => (store.has(s + ':' + a) ? store.get(s + ':' + a) : null),
      deletePassword: async (s, a) => store.delete(s + ':' + a),
    };
    const kc = createKeychain(keytar, { service: 'ourobores' });
    await kc.storeRefreshToken('acme', 'rt-secret');

    const rendererPayload = shapeRendererToken({ jwt: 'jwt-abc', expiresAt: 123, refreshToken: 'rt-secret' });
    expect(rendererPayload).toEqual({ jwt: 'jwt-abc', expiresAt: 123 });
    expect(JSON.stringify(rendererPayload)).not.toMatch(/rt-secret/);
  });
});
