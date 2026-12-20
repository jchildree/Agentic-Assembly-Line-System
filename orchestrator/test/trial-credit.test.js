const { createTenantContext } = require('../tenant-scope');
const { evaluateTrialEligibility, grantTrialCredit } = require('../trial-credit');
const { makeFileStore } = require('./helpers/store-fixture');

let store;
beforeEach(async () => { ({ store } = await makeFileStore('aal-trial-')); });

const OK = { googleVerified: true, cardValidated: true };

test('eligible only when google-verified AND card-validated AND no prior trial', async () => {
  const ctx = createTenantContext('tenant-a');
  expect(await evaluateTrialEligibility(store, ctx, OK)).toEqual({ eligible: true, reason: 'eligible' });
  expect((await evaluateTrialEligibility(store, ctx, { googleVerified: false, cardValidated: true })).reason).toBe('google_unverified');
  expect((await evaluateTrialEligibility(store, ctx, { googleVerified: true, cardValidated: false })).reason).toBe('card_unvalidated');
});

test('a Sybil cannot farm trial credit: a second grant credits nothing', async () => {
  const ctx = createTenantContext('tenant-a');
  await grantTrialCredit(store, ctx, { trialUsd: 5 });
  expect(await store.ledger.balanceOf(ctx)).toBe(5000000);
  await grantTrialCredit(store, ctx, { trialUsd: 5 });
  expect(await store.ledger.balanceOf(ctx)).toBe(5000000);
  expect((await evaluateTrialEligibility(store, ctx, OK)).eligible).toBe(false);
});

test('the trial grant uses the deterministic per-tenant idem key', async () => {
  const ctx = createTenantContext('tenant-a');
  await grantTrialCredit(store, ctx, { trialUsd: 5 });
  const rows = await store.ledger.readLedger(ctx);
  expect(rows.some(r => r.idem_key === 'trial:tenant-a')).toBe(true);
});

test('after a grant, eligibility reports trial_already_granted directly', async () => {
  const ctx = createTenantContext('tenant-b');
  await grantTrialCredit(store, ctx, { trialUsd: 5 });
  const verdict = await evaluateTrialEligibility(store, ctx, OK);
  expect(verdict.eligible).toBe(false);
  expect(verdict.reason).toBe('trial_already_granted');
});

test('grantTrialCredit throws when trialUsd is missing or non-positive', async () => {
  const ctx = createTenantContext('tenant-c');
  await expect(grantTrialCredit(store, ctx, {})).rejects.toThrow(/trialUsd/);
  await expect(grantTrialCredit(store, ctx, { trialUsd: 0 })).rejects.toThrow(/trialUsd/);
  await expect(grantTrialCredit(store, ctx, { trialUsd: -1 })).rejects.toThrow(/trialUsd/);
});
