const { costUsd } = require('../config/pricing');

test('costUsd with no cache fields matches plain input/output pricing (backward compatible)', () => {
  const usd = costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000_000, tokens_out: 1_000_000 });
  expect(usd).toBeCloseTo(3 + 15);
});

test('costUsd bills cache writes at 1.25x the base input rate', () => {
  const usd = costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0, tokens_cache_write: 1_000_000, tokens_cache_read: 0 });
  expect(usd).toBeCloseTo(3 * 1.25);
});

test('costUsd bills cache reads at 0.1x the base input rate', () => {
  const usd = costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0, tokens_cache_write: 0, tokens_cache_read: 1_000_000 });
  expect(usd).toBeCloseTo(3 * 0.1);
});

test('costUsd sums base input, cache write, cache read, and output', () => {
  const usd = costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 200_000, tokens_out: 50_000, tokens_cache_write: 100_000, tokens_cache_read: 800_000 });
  const expected = (200_000 / 1_000_000) * 3
    + (50_000 / 1_000_000) * 15
    + (100_000 / 1_000_000) * 3 * 1.25
    + (800_000 / 1_000_000) * 3 * 0.1;
  expect(usd).toBeCloseTo(expected);
});

test('costUsd for a provider with no cache multipliers bills cache fields at the base input rate', () => {
  const usd = costUsd('gemini', { model: 'gemini-3.1-flash-lite', tokens_in: 1_000_000, tokens_out: 0, tokens_cache_write: 1_000_000, tokens_cache_read: 1_000_000 });
  expect(usd).toBeCloseTo(0.25 * 3);
});
