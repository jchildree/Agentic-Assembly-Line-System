'use strict';

const {
  LEDGER_METHODS,
  TENANT_METHODS,
  assertStoreShape,
} = require('../../storage/interface');

function fullBackend() {
  const ledger = {};
  const tenants = {};
  for (const name of LEDGER_METHODS) ledger[name] = () => {};
  for (const name of TENANT_METHODS) tenants[name] = () => {};
  return { kind: 'fake', ledger, tenants };
}

describe('storage interface', () => {
  test('the method lists match the documented contract', () => {
    expect(LEDGER_METHODS).toEqual([
      'creditWallet',
      'debitWallet',
      'listDebits',
      'readTenantRows',
      'balanceOf',
      'hasSufficientBalance',
      'appendLedger',
      'readLedger',
      'recordRun',
      'listRuns',
    ]);
    expect(TENANT_METHODS).toEqual([
      'resolveTenantByStripeCustomer',
      'upsertStripeCustomer',
      'setTier',
      'tierOf',
      'customerIdFor',
    ]);
  });

  test('assertStoreShape accepts a backend that implements every method', () => {
    const backend = fullBackend();
    expect(assertStoreShape(backend)).toBe(backend);
  });

  test('assertStoreShape names every missing method', () => {
    expect(() => assertStoreShape({ ledger: {}, tenants: {} })).toThrow(/ledger\.creditWallet/);
    expect(() => assertStoreShape({ ledger: {}, tenants: {} })).toThrow(/tenants\.tierOf/);
  });

  test('assertStoreShape rejects a non-object backend', () => {
    expect(() => assertStoreShape(null)).toThrow(/must be an object/);
    expect(() => assertStoreShape('file')).toThrow(/must be an object/);
  });
});
