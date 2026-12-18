'use strict';

const { TenantScopeError, createTenantContext } = require('../../tenant-scope');
const { assertStoreShape } = require('../../storage/interface');

// defineStoreContract(label, makeBackend)
//   label:       string used in the describe block (for example 'file', 'postgres').
//   makeBackend: async () => ({ backend, cleanup }). Called before every test so
//                each case starts from an empty store. cleanup is awaited after
//                every test.
// Every case here must pass against every backend. Backend-specific cases live
// in that backend's own test file.
function defineStoreContract(label, makeBackend) {
  describe('storage contract: ' + label, () => {
    const acme = createTenantContext('acme');
    const globex = createTenantContext('globex');
    let backend;
    let cleanup;

    beforeEach(async () => {
      const made = await makeBackend();
      backend = assertStoreShape(made.backend);
      cleanup = made.cleanup;
    });

    afterEach(async () => {
      await cleanup();
    });

    describe('ledger', () => {
      test('balanceOf is 0 for a tenant with no rows', async () => {
        expect(await backend.ledger.balanceOf(acme)).toBe(0);
      });

      test('creditWallet adds amountMicros and returns the new balance', async () => {
        const result = await backend.ledger.creditWallet(acme, {
          amountMicros: 10000000,
          stripeRef: 'pi_1',
          idemKey: 'evt_1',
        });
        expect(result).toEqual({ balanceMicros: 10000000 });
        expect(await backend.ledger.balanceOf(acme)).toBe(10000000);
      });

      test('creditWallet with a repeated idemKey credits once', async () => {
        const first = await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'dup' });
        const second = await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'dup' });
        expect(first).toEqual({ balanceMicros: 1000000 });
        expect(second).toEqual({ balanceMicros: 1000000 });
        expect(await backend.ledger.balanceOf(acme)).toBe(1000000);
      });

      test('creditWallet rejects non-integer, zero, negative and non-number amounts', async () => {
        for (const bad of [0, -1, 1.5, '5', NaN, Infinity]) {
          await expect(
            backend.ledger.creditWallet(acme, { amountMicros: bad, idemKey: 'bad-' + String(bad) })
          ).rejects.toThrow();
        }
        expect(await backend.ledger.balanceOf(acme)).toBe(0);
      });

      test('creditWallet requires a non-empty idemKey', async () => {
        await expect(backend.ledger.creditWallet(acme, { amountMicros: 1 })).rejects.toThrow(/idemKey/);
      });

      test('debitWallet records the marked-up charge and lowers the balance', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 5000000, idemKey: 'd0' });
        const result = await backend.ledger.debitWallet(acme, {
          idemKey: 'run-1:build-ai:1',
          provider: 'claude',
          model: 'm',
          tokensIn: 10,
          tokensOut: 5,
          providerCostMicros: 1000000,
          marginMultiplier: 1.5,
          runId: 'run-1',
        });
        expect(result).toEqual({ balanceMicros: 3500000, replayed: false });
        expect(await backend.ledger.balanceOf(acme)).toBe(3500000);
      });

      test('debitWallet rejects a margin below 1 and a negative cost', async () => {
        await expect(
          backend.ledger.debitWallet(acme, { providerCostMicros: 1, marginMultiplier: 0.9 })
        ).rejects.toThrow();
        await expect(
          backend.ledger.debitWallet(acme, { providerCostMicros: -1, marginMultiplier: 1 })
        ).rejects.toThrow();
      });

      test('debitWallet with a repeated idemKey charges once and reports replayed', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 5000000, idemKey: 'r0' });
        const args = { idemKey: 'run-9:qa-ai:1', providerCostMicros: 1000000, marginMultiplier: 1, runId: 'run-9' };
        const first = await backend.ledger.debitWallet(acme, args);
        const again = await backend.ledger.debitWallet(acme, args);
        expect(first).toEqual({ balanceMicros: 4000000, replayed: false });
        expect(again).toEqual({ balanceMicros: 4000000, replayed: true });
      });

      test('debitWallet requires an idemKey', async () => {
        await expect(
          backend.ledger.debitWallet(acme, { providerCostMicros: 1, marginMultiplier: 1 })
        ).rejects.toThrow(/idemKey/);
      });

      test('listDebits filters by runId and readTenantRows returns every row', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 5000000, idemKey: 'l0' });
        const base = { providerCostMicros: 1, marginMultiplier: 1 };
        await backend.ledger.debitWallet(acme, { ...base, idemKey: 'run-a:input-ai:1', runId: 'run-a' });
        await backend.ledger.debitWallet(acme, { ...base, idemKey: 'run-b:input-ai:1', runId: 'run-b' });
        const debits = await backend.ledger.listDebits(acme, { runId: 'run-a' });
        expect(debits.map(r => r.idem_key)).toEqual(['run-a:input-ai:1']);
        expect(await backend.ledger.listDebits(globex, { runId: 'run-a' })).toEqual([]);
        expect(await backend.ledger.readTenantRows(acme)).toHaveLength(3);
      });

      test('hasSufficientBalance is inclusive at the boundary', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 2000000, idemKey: 'h1' });
        expect(await backend.ledger.hasSufficientBalance(acme, 2000000)).toBe(true);
        expect(await backend.ledger.hasSufficientBalance(acme, 2000001)).toBe(false);
      });

      test('appendLedger and readLedger round-trip and force tenant_id from the context', async () => {
        await backend.ledger.appendLedger(acme, { kind: 'note', detail: 'x', tenant_id: 'globex' });
        const rows = await backend.ledger.readLedger(acme);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ kind: 'note', detail: 'x', tenant_id: 'acme' });
        expect(await backend.ledger.readLedger(globex)).toEqual([]);
      });

      test('credits and debits never leak across tenants', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 3000000, idemKey: 'i1' });
        await backend.ledger.creditWallet(globex, { amountMicros: 1000000, idemKey: 'i2' });
        await backend.ledger.debitWallet(acme, {
          idemKey: 'iso-1',
          provider: 'claude',
          model: 'm',
          providerCostMicros: 1000000,
          marginMultiplier: 2,
        });
        expect(await backend.ledger.balanceOf(acme)).toBe(1000000);
        expect(await backend.ledger.balanceOf(globex)).toBe(1000000);
      });

      test('recordRun and listRuns are tenant scoped and keep append order', async () => {
        await backend.ledger.recordRun(acme, { runId: 'r1', status: 'done' });
        await backend.ledger.recordRun(acme, { runId: 'r2', status: 'running' });
        await backend.ledger.recordRun(globex, { runId: 'r9', status: 'done' });
        const acmeRuns = await backend.ledger.listRuns(acme);
        expect(acmeRuns.map(r => [r.runId, r.status])).toEqual([
          ['r1', 'done'],
          ['r2', 'running'],
        ]);
        expect(await backend.ledger.listRuns(globex)).toHaveLength(1);
      });

      test('recordRun requires a non-empty runId', async () => {
        await expect(backend.ledger.recordRun(acme, { status: 'done' })).rejects.toThrow(/runId/);
      });
    });

    describe('tenants', () => {
      test('resolveTenantByStripeCustomer returns null for an unknown customer', async () => {
        expect(await backend.tenants.resolveTenantByStripeCustomer('cus_unknown')).toBeNull();
      });

      test('upsertStripeCustomer links a customer and resolve returns the tenant context', async () => {
        const link = await backend.tenants.upsertStripeCustomer(acme, 'cus_1');
        expect(link).toEqual({ customerId: 'cus_1', tenantId: 'acme' });
        const resolved = await backend.tenants.resolveTenantByStripeCustomer('cus_1');
        expect(resolved.tenantId).toBe('acme');
      });

      test('upsertStripeCustomer is idempotent for the same tenant', async () => {
        await backend.tenants.upsertStripeCustomer(acme, 'cus_2');
        await backend.tenants.upsertStripeCustomer(acme, 'cus_2');
        const resolved = await backend.tenants.resolveTenantByStripeCustomer('cus_2');
        expect(resolved.tenantId).toBe('acme');
      });

      test('customerIdFor returns the linked customer or null', async () => {
        expect(await backend.tenants.customerIdFor(acme)).toBeNull();
        await backend.tenants.upsertStripeCustomer(acme, 'cus_for');
        expect(await backend.tenants.customerIdFor(acme)).toBe('cus_for');
        expect(await backend.tenants.customerIdFor(globex)).toBeNull();
      });

      test('upsertStripeCustomer rejects an empty customer id', async () => {
        await expect(backend.tenants.upsertStripeCustomer(acme, '')).rejects.toThrow();
      });

      test('setTier and tierOf round-trip the status and price id', async () => {
        await backend.tenants.setTier(acme, {
          status: 'active',
          subscription: { items: { data: [{ price: { id: 'price_1' } }] } },
        });
        expect(await backend.tenants.tierOf(acme)).toMatchObject({ status: 'active', priceId: 'price_1' });
        expect(await backend.tenants.tierOf(globex)).toBeNull();
      });
    });

    test('every ledger and tenant method fails closed on a missing or malformed context', async () => {
      const badContexts = [undefined, null, 'acme', {}, { tenantId: '' }, { tenantId: '../evil' }];
      const calls = [
        c => backend.ledger.balanceOf(c),
        c => backend.ledger.creditWallet(c, { amountMicros: 1, idemKey: 'x' }),
        c => backend.ledger.debitWallet(c, { idemKey: 'x', providerCostMicros: 1, marginMultiplier: 1 }),
        c => backend.ledger.listDebits(c, { runId: 'r' }),
        c => backend.ledger.readTenantRows(c),
        c => backend.ledger.hasSufficientBalance(c, 1),
        c => backend.ledger.appendLedger(c, { kind: 'x' }),
        c => backend.ledger.readLedger(c),
        c => backend.ledger.recordRun(c, { runId: 'r' }),
        c => backend.ledger.listRuns(c),
        c => backend.tenants.upsertStripeCustomer(c, 'cus_bad'),
        c => backend.tenants.setTier(c, { status: 'active' }),
        c => backend.tenants.tierOf(c),
        c => backend.tenants.customerIdFor(c),
      ];
      for (const call of calls) {
        for (const bad of badContexts) {
          await expect(call(bad)).rejects.toBeInstanceOf(TenantScopeError);
        }
      }
    });
  });
}

module.exports = { defineStoreContract };
