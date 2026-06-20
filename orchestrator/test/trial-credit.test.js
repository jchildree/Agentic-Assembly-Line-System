const os = require('os');
const path = require('path');
const fs = require('fs');
const { createTenantContext } = require('../tenant-scope');
const { balanceOf } = require('../wallet');
const { evaluateTrialEligibility, grantTrialCredit } = require('../trial-credit');

let tmpDir, runsDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-trial-')); runsDir = path.join(tmpDir, 'runs'); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('eligible only when google-verified AND card-validated AND no prior trial', () => {
  const ctx = createTenantContext('tenant-a');
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: true }).eligible).toBe(true);
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: false, cardValidated: true }).eligible).toBe(false);
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: false }).eligible).toBe(false);
});

test('a Sybil cannot farm trial credit: a second grant credits nothing', () => {
  const ctx = createTenantContext('tenant-a');
  grantTrialCredit(runsDir, ctx, { trialUsd: 5 });
  const afterFirst = balanceOf(runsDir, ctx);
  grantTrialCredit(runsDir, ctx, { trialUsd: 5 }); // replay
  const afterSecond = balanceOf(runsDir, ctx);
  expect(afterFirst).toBeCloseTo(5);
  expect(afterSecond).toBeCloseTo(5); // idempotent -- not 10
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: true }).eligible).toBe(false);
});

test('after a grant, eligibility reports trial_already_granted directly', () => {
  const ctx = createTenantContext('tenant-b');
  grantTrialCredit(runsDir, ctx, { trialUsd: 5 });
  const verdict = evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: true });
  expect(verdict.eligible).toBe(false);
  expect(verdict.reason).toBe('trial_already_granted');
});

test('grantTrialCredit throws when trialUsd is missing or non-positive', () => {
  const ctx = createTenantContext('tenant-c');
  expect(() => grantTrialCredit(runsDir, ctx, {})).toThrow(/trialUsd/);
  expect(() => grantTrialCredit(runsDir, ctx, { trialUsd: 0 })).toThrow(/trialUsd/);
});
