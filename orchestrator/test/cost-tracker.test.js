const { CostTracker } = require('../cost-tracker');

test('accumulates costs across lanes', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { provider: 'gemini', model: 'gemini-3.1-flash-lite', tokens_in: 1_000_000, tokens_out: 0 });
  t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 1_000_000, tokens_out: 0 });
  expect(t.report().total_usd).toBeCloseTo(0.25 + 3);
});

test('per-lane breakdown recorded', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { provider: 'stub', tokens_in: 0, tokens_out: 0 });
  t.add('input-ai', { provider: 'stub', tokens_in: 0, tokens_out: 0 });
  expect(t.report().lanes['input-ai']).toBeCloseTo(0);
});

test('not over cap below threshold', () => {
  const t = new CostTracker(10);
  t.addRaw('input-ai', 9990000);
  expect(t.overCap()).toBe(false);
});

test('over cap at exact threshold', () => {
  const t = new CostTracker(10);
  t.addRaw('input-ai', 10000000);
  expect(t.overCap()).toBe(true);
});

test('null costEstimate adds 0', () => {
  const t = new CostTracker(5);
  t.add('input-ai', null);
  expect(t.report().total_usd).toBe(0);
});

test('no cap (null) -- never over cap', () => {
  const t = new CostTracker(null);
  t.addRaw('input-ai', 99999000000);
  expect(t.overCap()).toBe(false);
});

test('add returns computed usd', () => {
  const t = new CostTracker(100);
  const micros = t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 1_000_000, tokens_out: 0 });
  expect(micros).toBe(3000000);
});

test('add returns 0 for missing provider', () => {
  const t = new CostTracker(100);
  const usd = t.add('build-ai', { tokens_in: 1000, tokens_out: 500 });
  expect(usd).toBe(0);
});

test('addRaw accumulates raw usd without token conversion', () => {
  const t = new CostTracker(100);
  t.addRaw('_preabort', 4500000);
  t.addRaw('_preabort', 1250000);
  expect(t.report().total_usd).toBeCloseTo(5.75);
  expect(t.report().lanes['_preabort']).toBeCloseTo(5.75);
});

test('addRaw with undefined treats as 0', () => {
  const t = new CostTracker(5);
  t.addRaw('input-ai', undefined);
  expect(t.report().total_usd).toBe(0);
});

test('add bills cache write/read tokens through to costUsd', () => {
  const t = new CostTracker(100);
  const usd = t.add('build-ai', {
    provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0,
    tokens_cache_write: 1_000_000, tokens_cache_read: 1_000_000
  });
  expect(usd).toBe(Math.round((3 * 1.25 + 3 * 0.1) * 1e6));
});

test('report exposes cacheSavingsUsd: full input price minus discounted read price', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0, tokens_cache_write: 0, tokens_cache_read: 1_000_000 });
  const fullPriceUsd = 3;
  const actualUsd = 3 * 0.1;
  expect(t.report().cacheSavingsUsd).toBeCloseTo(fullPriceUsd - actualUsd);
});

test('report cacheSavingsUsd accumulates across multiple add calls', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0, tokens_cache_read: 500_000 });
  t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 0, tokens_out: 0, tokens_cache_read: 500_000 });
  const fullPriceUsd = 3;
  const actualUsd = 3 * 0.1;
  expect(t.report().cacheSavingsUsd).toBeCloseTo(fullPriceUsd - actualUsd);
});

test('report cacheSavingsUsd is 0 when no cache reads occurred', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 1000, tokens_out: 500 });
  expect(t.report().cacheSavingsUsd).toBe(0);
});

test('add bills image_usd surcharge for an image lane', () => {
  const { CostTracker } = require('../cost-tracker');
  const t = new CostTracker(Infinity);
  const usd = t.add('qa-ai', { provider: 'openai', tokens_in: 0, tokens_out: 0, image_usd: 0.12 });
  expect(usd).toBe(120000);
  expect(t.report().total_usd).toBeCloseTo(0.12, 5);
});

test('model on the estimate selects its own rate, not the provider default', () => {
  const t = new CostTracker(100);
  const sonnet = t.add('build-ai', { provider: 'claude', model: 'claude-sonnet-4-6', tokens_in: 1_000_000 });
  const unknown = t.add('build-ai', { provider: 'claude', model: 'claude-unknown-9', tokens_in: 1_000_000 });
  expect(sonnet).toBe(3000000);
  expect(unknown).toBe(5000000);
});

test('report exposes micro totals and addRaw returns nothing', () => {
  const t = new CostTracker(5);
  expect(t.addRaw('lane-a', 1234567)).toBeUndefined();
  expect(t.totalMicros()).toBe(1234567);
  const r = t.report();
  expect(r.total_micros).toBe(1234567);
  expect(r.cap_micros).toBe(5000000);
  expect(r.lanes_micros['lane-a']).toBe(1234567);
  expect(r.total_usd).toBeCloseTo(1.234567, 6);
});

test('overCap compares integer micros with >= at the exact boundary', () => {
  const at = new CostTracker(0.001);
  at.addRaw('a', 1000);
  expect(at.overCap()).toBe(true);
  const below = new CostTracker(0.001);
  below.addRaw('a', 999);
  expect(below.overCap()).toBe(false);
});

test('addRaw rejects non-integer or negative micros', () => {
  const t = new CostTracker(5);
  expect(() => t.addRaw('a', 1.5)).toThrow();
  expect(() => t.addRaw('a', -1)).toThrow();
});
