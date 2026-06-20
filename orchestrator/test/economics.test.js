'use strict';

const {
  subPriceFloor,
  meetsSubPriceFloor,
  includedQuotaGuardHolds,
} = require('../economics');

describe('C10-06 economics: sub price floor', () => {
  test('floor = (monthlyInfraTotal / activeUsers) / targetMargin', () => {
    const floor = subPriceFloor({ monthlyInfraTotal: 4000, activeUsers: 100, targetMargin: 0.5 });
    expect(floor).toBe(80);
  });

  test('meetsSubPriceFloor is true at the floor and above, false below', () => {
    const args = { monthlyInfraTotal: 4000, activeUsers: 100, targetMargin: 0.5 };
    expect(meetsSubPriceFloor(80, args)).toBe(true);
    expect(meetsSubPriceFloor(80.01, args)).toBe(true);
    expect(meetsSubPriceFloor(79.99, args)).toBe(false);
  });

  test('fails closed on non-positive users or margin', () => {
    expect(() => subPriceFloor({ monthlyInfraTotal: 4000, activeUsers: 0, targetMargin: 0.5 })).toThrow();
    expect(() => subPriceFloor({ monthlyInfraTotal: 4000, activeUsers: 100, targetMargin: 0 })).toThrow();
    expect(() => subPriceFloor({ monthlyInfraTotal: -1, activeUsers: 100, targetMargin: 0.5 })).toThrow();
  });
});

describe('C10-06 economics: included-quota guard', () => {
  test('holds when sub price clears worst-case included-run cost + per-user infra', () => {
    expect(includedQuotaGuardHolds({
      subPrice: 80, includedRuns: 5, maxRunCostUsd: 5, infraPerUser: 40,
    })).toBe(true);
  });

  test('fails when every included run at max cap would erase the margin', () => {
    expect(includedQuotaGuardHolds({
      subPrice: 80, includedRuns: 10, maxRunCostUsd: 5, infraPerUser: 40,
    })).toBe(false);
  });

  test('exact break-even (residual 0) does NOT hold (strict > 0)', () => {
    expect(includedQuotaGuardHolds({
      subPrice: 50, includedRuns: 2, maxRunCostUsd: 5, infraPerUser: 40,
    })).toBe(false);
  });

  test('fails closed on negative inputs', () => {
    expect(() => includedQuotaGuardHolds({
      subPrice: -1, includedRuns: 5, maxRunCostUsd: 5, infraPerUser: 40,
    })).toThrow();
  });
});
