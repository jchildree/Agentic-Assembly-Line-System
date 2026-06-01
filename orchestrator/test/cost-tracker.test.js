const { CostTracker } = require('../cost-tracker');

test('accumulates costs across lanes', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { usd: 3 });
  t.add('build-ai', { usd: 4 });
  expect(t.report().total_usd).toBeCloseTo(7);
});

test('per-lane breakdown recorded', () => {
  const t = new CostTracker(100);
  t.add('input-ai', { usd: 2 });
  t.add('input-ai', { usd: 1 });
  expect(t.report().lanes['input-ai']).toBeCloseTo(3);
});

test('not over cap below threshold', () => {
  const t = new CostTracker(10);
  t.add('input-ai', { usd: 9.99 });
  expect(t.overCap()).toBe(false);
});

test('over cap at exact threshold', () => {
  const t = new CostTracker(10);
  t.add('input-ai', { usd: 10 });
  expect(t.overCap()).toBe(true);
});

test('null costEstimate adds 0', () => {
  const t = new CostTracker(5);
  t.add('input-ai', null);
  expect(t.report().total_usd).toBe(0);
});

test('no cap (null) -- never over cap', () => {
  const t = new CostTracker(null);
  t.add('input-ai', { usd: 99999 });
  expect(t.overCap()).toBe(false);
});
