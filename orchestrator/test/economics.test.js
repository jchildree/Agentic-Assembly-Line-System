'use strict';

const {
  subPriceFloorMicros,
  meetsSubPriceFloor,
  includedQuotaGuardHolds,
} = require('../economics');

describe('subPriceFloorMicros', () => {
  test('exact boundary returns the integer micro floor', () => {
    expect(subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0.5 })).toBe(80000000);
  });

  test('rounds up to the next micro, never down', () => {
    expect(subPriceFloorMicros({ monthlyInfraTotalMicros: 1000000, activeUsers: 3, targetMargin: 1 })).toBe(333334);
  });

  test('throws on invalid inputs', () => {
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 0, targetMargin: 0.5 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: -1, activeUsers: 100, targetMargin: 0.5 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 1.5, activeUsers: 100, targetMargin: 0.5 })).toThrow();
  });
});

describe('meetsSubPriceFloor', () => {
  const args = { monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0.5 };

  test('compares integer micros against the integer floor', () => {
    expect(meetsSubPriceFloor(80000000, args)).toBe(true);
    expect(meetsSubPriceFloor(80000001, args)).toBe(true);
    expect(meetsSubPriceFloor(79999999, args)).toBe(false);
  });

  test('rejects non-integer sub prices', () => {
    expect(() => meetsSubPriceFloor(80.5, args)).toThrow();
    expect(() => meetsSubPriceFloor(-1, args)).toThrow();
  });
});

describe('includedQuotaGuardHolds', () => {
  test('holds when residual is strictly positive', () => {
    expect(includedQuotaGuardHolds({
      subPriceMicros: 100000000, includedRuns: 10, maxRunCostMicros: 5000000, infraPerUserMicros: 20000000,
    })).toBe(true);
  });

  test('break-even (residual 0) does not hold', () => {
    expect(includedQuotaGuardHolds({
      subPriceMicros: 70000000, includedRuns: 10, maxRunCostMicros: 5000000, infraPerUserMicros: 20000000,
    })).toBe(false);
  });

  test('throws on non-integer or negative inputs', () => {
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1.5, includedRuns: 1, maxRunCostMicros: 1, infraPerUserMicros: 0 })).toThrow();
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1, includedRuns: -1, maxRunCostMicros: 1, infraPerUserMicros: 0 })).toThrow();
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1, includedRuns: 1, maxRunCostMicros: 1, infraPerUserMicros: -1 })).toThrow();
  });
});

describe('guard verdicts agree on micro integers', () => {
  test('strict residual > 0 equals subPrice >= infra + 1 micro for every integer grid point', () => {
    for (let F = 0; F <= 4; F++) {
      for (let P = Math.max(0, F - 1); P <= F + 2; P++) {
        const strict = includedQuotaGuardHolds({ subPriceMicros: P, includedRuns: 0, maxRunCostMicros: 0, infraPerUserMicros: F });
        const floor = meetsSubPriceFloor(P, { monthlyInfraTotalMicros: F + 1, activeUsers: 1, targetMargin: 1 });
        expect(floor).toBe(strict);
      }
    }
  });
});
