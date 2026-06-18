'use strict';

const { phaseCostEstimate, evaluateCapBoundary } = require('../cap-guard');

describe('phaseCostEstimate', () => {
  test('returns the mean of valid samples', () => {
    expect(phaseCostEstimate([4, 6], 1)).toBe(5.0);
  });

  test('empty samples fall back to the fleet default', () => {
    expect(phaseCostEstimate([], 2.5)).toBe(2.5);
  });

  test('null samples fall back to the fleet default (no throw)', () => {
    expect(phaseCostEstimate(null, 2.5)).toBe(2.5);
  });

  test('undefined samples fall back to the fleet default (no throw)', () => {
    expect(phaseCostEstimate(undefined, 2.5)).toBe(2.5);
  });

  test('invalid samples are filtered out before averaging', () => {
    // negative and non-number are invalid -> mean of [2, 4] = 3.00
    expect(phaseCostEstimate([2, NaN, 'x', -1, 4], 9)).toBe(3.0);
  });

  test('all-invalid samples fall back to the fleet default', () => {
    expect(phaseCostEstimate([NaN, 'x', -1, Infinity], 7)).toBe(7.0);
  });

  test('allows a fleet default of exactly 0 (no history, zero seed -> 0)', () => {
    expect(phaseCostEstimate([], 0)).toBe(0);
    expect(phaseCostEstimate([NaN, 'x'], 0)).toBe(0);
  });

  test('throws on a negative fleetDefaultUsd', () => {
    expect(() => phaseCostEstimate([], -1)).toThrow();
  });

  test('throws on a non-number fleetDefaultUsd', () => {
    expect(() => phaseCostEstimate([], 'x')).toThrow();
  });
});

describe('evaluateCapBoundary', () => {
  test('proceeds when projected is within the cap', () => {
    const r = evaluateCapBoundary({ capUsd: 10, spentSoFarUsd: 3, nextPhaseEstimateUsd: 2 });
    expect(r).toEqual({
      proceed: true,
      projectedUsd: 5,
      capUsd: 10,
      remainingUsd: 7,
      shortfallUsd: 0,
      reason: 'within_cap',
    });
  });

  test('proceeds when projected is exactly at the cap boundary', () => {
    const r = evaluateCapBoundary({ capUsd: 10, spentSoFarUsd: 6, nextPhaseEstimateUsd: 4 });
    expect(r.proceed).toBe(true);
    expect(r.projectedUsd).toBe(10);
    expect(r.shortfallUsd).toBe(0);
    expect(r.reason).toBe('within_cap');
  });

  test('pauses when projected exceeds the cap', () => {
    const r = evaluateCapBoundary({ capUsd: 10, spentSoFarUsd: 8, nextPhaseEstimateUsd: 5 });
    expect(r).toEqual({
      proceed: false,
      projectedUsd: 13,
      capUsd: 10,
      remainingUsd: 2,
      shortfallUsd: 3,
      reason: 'cap_would_exceed',
    });
  });

  test('throws when capUsd is <= 0', () => {
    expect(() => evaluateCapBoundary({ capUsd: 0, spentSoFarUsd: 1, nextPhaseEstimateUsd: 1 })).toThrow();
  });

  test('throws on a negative spentSoFarUsd', () => {
    expect(() => evaluateCapBoundary({ capUsd: 10, spentSoFarUsd: -1, nextPhaseEstimateUsd: 1 })).toThrow();
  });

  test('throws on a non-finite nextPhaseEstimateUsd', () => {
    expect(() => evaluateCapBoundary({ capUsd: 10, spentSoFarUsd: 1, nextPhaseEstimateUsd: Infinity })).toThrow();
  });

  test('float safety: no drift breaks the boundary (0.10 + 0.20 == 0.30)', () => {
    const r = evaluateCapBoundary({ capUsd: 0.3, spentSoFarUsd: 0.1, nextPhaseEstimateUsd: 0.2 });
    expect(r.proceed).toBe(true);
    expect(r.projectedUsd).toBe(0.3);
    expect(r.shortfallUsd).toBe(0);
    expect(r.reason).toBe('within_cap');
  });
});
