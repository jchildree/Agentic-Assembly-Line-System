const fmt = require('../../web/lib/format');
const { webcrypto } = require('crypto');

test('escapeHtml escapes the five dangerous characters and nullish', () => {
  expect(fmt.escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  expect(fmt.escapeHtml(null)).toBe('');
});

test('formatUsd', () => {
  expect(fmt.formatUsd(3)).toBe('$3.00');
  expect(fmt.formatUsd(0.0123, 3)).toBe('$0.012');
  expect(fmt.formatUsd(undefined)).toBe('--');
  expect(fmt.formatUsd(NaN)).toBe('--');
});

test('walletUsd prefers balanceUsd then balanceMicros', () => {
  expect(fmt.walletUsd({ balanceUsd: 12.5 })).toBe(12.5);
  expect(fmt.walletUsd({ balanceMicros: 2500000 })).toBe(2.5);
  expect(fmt.walletUsd({})).toBeNull();
  expect(fmt.walletUsd(null)).toBeNull();
});

test('runsRemaining uses avgRunCostUsd', () => {
  expect(fmt.runsRemaining({ balanceUsd: 10, avgRunCostUsd: 4 })).toBe(2);
  expect(fmt.runsRemaining({ balanceUsd: 10 })).toBeNull();
  expect(fmt.runsRemaining({ balanceUsd: 10, avgRunCostUsd: 0 })).toBeNull();
});

test('isLowBalance', () => {
  expect(fmt.isLowBalance(0.5)).toBe(true);
  expect(fmt.isLowBalance(1)).toBe(false);
  expect(fmt.isLowBalance(null)).toBe(false);
});

test('parseTopupAmount', () => {
  expect(fmt.parseTopupAmount('25')).toEqual({ ok: true, amount: 25 });
  expect(fmt.parseTopupAmount('10.005')).toEqual({ ok: true, amount: 10.01 });
  expect(fmt.parseTopupAmount('9.99').ok).toBe(false);
  expect(fmt.parseTopupAmount('9.99').error).toMatch(/Minimum top-up is \$10/);
  expect(fmt.parseTopupAmount('501').error).toMatch(/Maximum/);
  expect(fmt.parseTopupAmount('abc').error).toMatch(/valid amount/);
});

test('parseRunInput validates slug and cap', () => {
  expect(fmt.parseRunInput('my-feature-1', '2.5')).toEqual({ ok: true, slug: 'my-feature-1', capUsd: 2.5 });
  expect(fmt.parseRunInput('', '2').ok).toBe(false);
  expect(fmt.parseRunInput('bad slug!', '2').ok).toBe(false);
  expect(fmt.parseRunInput('ok', '0.05').error).toMatch(/at least \$0.10/);
});

test('state helpers', () => {
  expect(fmt.isRunning('BUILD_RUNNING')).toBe(true);
  expect(fmt.isRunning('PHASE_COMPLETE')).toBe(false);
  expect(fmt.isResumable('ABORTED')).toBe(true);
  expect(fmt.isResumable('BUILD_RUNNING')).toBe(false);
  expect(fmt.stateClass('QA_RUNNING')).toBe('status-QA_RUNNING');
  expect(fmt.stateClass('<x>')).toBe('status-unknown');
  expect(fmt.stateClass(undefined)).toBe('status-unknown');
  expect(fmt.validRunId('run-2026_01.a')).toBe(true);
  expect(fmt.validRunId('../etc')).toBe(false);
});

test('safeCheckoutUrl only allows https stripe.com hosts', () => {
  expect(fmt.safeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_test_1')).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
  expect(fmt.safeCheckoutUrl('http://checkout.stripe.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('https://evil.example.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('https://stripe.com.evil.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('javascript:alert(1)')).toBeNull();
  expect(fmt.safeCheckoutUrl(undefined)).toBeNull();
});

test('newIdempotencyKey is 32 hex chars (within 16-64) and unique', () => {
  const a = fmt.newIdempotencyKey(webcrypto);
  const b = fmt.newIdempotencyKey(webcrypto);
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(a).not.toBe(b);
});
