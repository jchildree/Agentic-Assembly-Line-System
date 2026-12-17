const { validateTopUp } = require('../min-topup');

test('accepts a top-up at or above the minimum', () => {
  expect(validateTopUp({ amountUsd: 10, minTopUpUsd: 5 })).toEqual({ ok: true, amountMicros: 10000000 });
  expect(validateTopUp({ amountUsd: 5, minTopUpUsd: 5 })).toEqual({ ok: true, amountMicros: 5000000 });
});

test('rejects a top-up below the minimum', () => {
  const v = validateTopUp({ amountUsd: 2, minTopUpUsd: 5 });
  expect(v.ok).toBe(false);
  expect(v.reason).toMatch(/minimum/i);
  expect(v.amountMicros).toBe(2000000);
});

test('throws on non-finite or non-positive inputs', () => {
  expect(() => validateTopUp({ amountUsd: 0, minTopUpUsd: 5 })).toThrow();
  expect(() => validateTopUp({ amountUsd: 10, minTopUpUsd: 0 })).toThrow();
  expect(() => validateTopUp({ amountUsd: NaN, minTopUpUsd: 5 })).toThrow();
  expect(() => validateTopUp({ amountUsd: Infinity, minTopUpUsd: 5 })).toThrow();
  expect(() => validateTopUp({ amountUsd: -1, minTopUpUsd: 5 })).toThrow();
  expect(() => validateTopUp({ amountUsd: 10, minTopUpUsd: NaN })).toThrow();
  expect(() => validateTopUp()).toThrow(); // no args
});
