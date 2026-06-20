const { formatBalance, runsRemaining, phaseBar, burnDown, walletFromLedger } = require('./dashboard');

test('formatBalance renders USD to 2 decimals', () => {
  expect(formatBalance(42.1)).toBe('$42.10');
  expect(formatBalance(0)).toBe('$0.00');
});

test('formatBalance treats NaN/undefined as $0.00', () => {
  expect(formatBalance(NaN)).toBe('$0.00');
  expect(formatBalance(undefined)).toBe('$0.00');
});

test('phaseBar falls back to the first phase for an unknown state', () => {
  expect(phaseBar('UNKNOWN')).toEqual({ index: 0, total: 4, label: 'Input' });
});

test('walletFromLedger derives balance = seed minus ledger spend, shared with Costs', () => {
  const entries = [{ totalUsd: 1.5 }, { totalUsd: 2.5 }, { totalUsd: 0 }];
  const v = walletFromLedger(50, entries);
  expect(v.spentUsd).toBeCloseTo(4.0);
  expect(v.balanceUsd).toBeCloseTo(46.0);
  expect(v.avgRunCostUsd).toBeCloseTo(2.0); // mean of positive totals (1.5, 2.5)
  expect(v.runs).toBe(23); // floor(46 / 2)
});

test('walletFromLedger with no history uses a $1 fleet-seed for the runs estimate', () => {
  const v = walletFromLedger(10, []);
  expect(v.spentUsd).toBe(0);
  expect(v.balanceUsd).toBeCloseTo(10);
  expect(v.avgRunCostUsd).toBe(0);
  expect(v.runs).toBe(10); // floor(10 / 1)
});

test('runsRemaining uses the server count when present, else floor(balance/avgRunCost)', () => {
  expect(runsRemaining({ serverCount: 9 })).toBe(9);
  expect(runsRemaining({ balanceUsd: 42, avgRunCostUsd: 5 })).toBe(8);
  expect(runsRemaining({ balanceUsd: 42, avgRunCostUsd: 0 })).toBe(0); // guard div-by-zero
});

test('phaseBar maps a run state to a 4-phase index', () => {
  expect(phaseBar('INPUT_RUNNING')).toEqual({ index: 0, total: 4, label: 'Input' });
  expect(phaseBar('QA_RUNNING')).toEqual({ index: 2, total: 4, label: 'QA' });
  expect(phaseBar('OWNER_UAT')).toEqual({ index: 3, total: 4, label: 'UAT' });
});

test('burnDown computes spent and estimated remaining against the cap', () => {
  expect(burnDown({ capUsd: 5, spentUsd: 3.1 })).toEqual({ spentUsd: 3.1, remainingUsd: 1.9, fraction: 0.62 });
});
