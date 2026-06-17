const { CostTracker } = require('../cost-tracker');

test('accumulates costs across lanes', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { provider: 'gemini', tokens_in: 1_000_000, tokens_out: 0 });
  t.add('build-ai', { provider: 'claude', tokens_in: 1_000_000, tokens_out: 0 });
  expect(t.report().total_usd).toBeCloseTo(0.075 + 0.003);
});

test('per-lane breakdown recorded', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { provider: 'stub', tokens_in: 0, tokens_out: 0 });
  t.add('input-ai', { provider: 'stub', tokens_in: 0, tokens_out: 0 });
  expect(t.report().lanes['input-ai']).toBeCloseTo(0);
});

test('not over cap below threshold', () => {
  const t = new CostTracker(10);
  t.addRaw('input-ai', 9.99);
  expect(t.overCap()).toBe(false);
});

test('over cap at exact threshold', () => {
  const t = new CostTracker(10);
  t.addRaw('input-ai', 10);
  expect(t.overCap()).toBe(true);
});

test('null costEstimate adds 0', () => {
  const t = new CostTracker(5);
  t.add('input-ai', null);
  expect(t.report().total_usd).toBe(0);
});

test('no cap (null) -- never over cap', () => {
  const t = new CostTracker(null);
  t.addRaw('input-ai', 99999);
  expect(t.overCap()).toBe(false);
});

test('add returns computed usd', () => {
  const t = new CostTracker(100);
  const usd = t.add('build-ai', { provider: 'claude', tokens_in: 1_000_000, tokens_out: 0 });
  expect(usd).toBeCloseTo(0.003);
});

test('add returns 0 for missing provider', () => {
  const t = new CostTracker(100);
  const usd = t.add('build-ai', { tokens_in: 1000, tokens_out: 500 });
  expect(usd).toBe(0);
});

test('addRaw accumulates raw usd without token conversion', () => {
  const t = new CostTracker(100);
  t.addRaw('_preabort', 4.50);
  t.addRaw('_preabort', 1.25);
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
    provider: 'claude', tokens_in: 0, tokens_out: 0,
    tokens_cache_write: 1_000_000, tokens_cache_read: 1_000_000
  });
  expect(usd).toBeCloseTo(0.003 * 1.25 + 0.003 * 0.1);
});

test('report exposes cacheSavingsUsd: full input price minus discounted read price', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', tokens_in: 0, tokens_out: 0, tokens_cache_write: 0, tokens_cache_read: 1_000_000 });
  const fullPriceUsd = 0.003;
  const actualUsd = 0.003 * 0.1;
  expect(t.report().cacheSavingsUsd).toBeCloseTo(fullPriceUsd - actualUsd);
});

test('report cacheSavingsUsd accumulates across multiple add calls', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', tokens_in: 0, tokens_out: 0, tokens_cache_read: 500_000 });
  t.add('build-ai', { provider: 'claude', tokens_in: 0, tokens_out: 0, tokens_cache_read: 500_000 });
  const fullPriceUsd = 0.003;
  const actualUsd = 0.003 * 0.1;
  expect(t.report().cacheSavingsUsd).toBeCloseTo(fullPriceUsd - actualUsd);
});

test('report cacheSavingsUsd is 0 when no cache reads occurred', () => {
  const t = new CostTracker(100);
  t.add('build-ai', { provider: 'claude', tokens_in: 1000, tokens_out: 500 });
  expect(t.report().cacheSavingsUsd).toBe(0);
});

test('add bills image_usd surcharge for an image lane', () => {
  const { CostTracker } = require('../cost-tracker');
  const t = new CostTracker(Infinity);
  const usd = t.add('qa-ai', { provider: 'openai', tokens_in: 0, tokens_out: 0, image_usd: 0.12 });
  expect(usd).toBeCloseTo(0.12, 5);
  expect(t.report().total_usd).toBeCloseTo(0.12, 5);
});
