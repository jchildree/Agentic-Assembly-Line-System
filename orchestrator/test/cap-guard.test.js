'use strict';

const { phaseCostEstimate, evaluateCapBoundary } = require('../cap-guard');

const M = usd => Math.round(usd * 1000000);

describe('phaseCostEstimate', () => {
  test('returns the mean of valid samples', () => {
    expect(phaseCostEstimate([M(4), M(6)], M(1))).toBe(M(5));
  });

  test('empty, null and undefined samples fall back to the fleet default', () => {
    expect(phaseCostEstimate([], M(2.5))).toBe(M(2.5));
    expect(phaseCostEstimate(null, M(2.5))).toBe(M(2.5));
    expect(phaseCostEstimate(undefined, M(2.5))).toBe(M(2.5));
  });

  test('invalid samples are filtered out before averaging', () => {
    expect(phaseCostEstimate([M(2), NaN, 'x', -1, 1.5, M(4)], M(9))).toBe(M(3));
  });

  test('all-invalid samples fall back to the fleet default', () => {
    expect(phaseCostEstimate([NaN, 'x', -1, Infinity], M(7))).toBe(M(7));
  });

  test('allows a fleet default of exactly 0', () => {
    expect(phaseCostEstimate([], 0)).toBe(0);
    expect(phaseCostEstimate([NaN, 'x'], 0)).toBe(0);
  });

  test('throws on a negative, fractional or non-number fleetDefaultMicros', () => {
    expect(() => phaseCostEstimate([], -1)).toThrow();
    expect(() => phaseCostEstimate([], 1.5)).toThrow();
    expect(() => phaseCostEstimate([], 'x')).toThrow();
  });
});

describe('evaluateCapBoundary', () => {
  test('proceeds when projected is within the cap', () => {
    expect(evaluateCapBoundary({ capMicros: M(10), spentSoFarMicros: M(3), nextPhaseEstimateMicros: M(2) })).toEqual({
      proceed: true,
      projectedMicros: M(5),
      capMicros: M(10),
      remainingMicros: M(7),
      shortfallMicros: 0,
      reason: 'within_cap',
    });
  });

  test('pauses when projected exceeds the cap', () => {
    expect(evaluateCapBoundary({ capMicros: M(10), spentSoFarMicros: M(8), nextPhaseEstimateMicros: M(5) })).toEqual({
      proceed: false,
      projectedMicros: M(13),
      capMicros: M(10),
      remainingMicros: M(2),
      shortfallMicros: M(3),
      reason: 'cap_would_exceed',
    });
  });

  test('projected == cap proceeds, one micro over pauses', () => {
    expect(evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 1000000 }).proceed).toBe(true);
    expect(evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 1000001 }).proceed).toBe(false);
  });

  test('no float drift: 0.1 + 0.2 micros equal 0.3 micros', () => {
    const r = evaluateCapBoundary({ capMicros: M(0.3), spentSoFarMicros: M(0.1), nextPhaseEstimateMicros: M(0.2) });
    expect(r.proceed).toBe(true);
    expect(r.projectedMicros).toBe(300000);
    expect(r.shortfallMicros).toBe(0);
  });

  test('throws on invalid inputs', () => {
    expect(() => evaluateCapBoundary({ capMicros: 0, spentSoFarMicros: 1, nextPhaseEstimateMicros: 1 })).toThrow();
    expect(() => evaluateCapBoundary({ capMicros: M(10), spentSoFarMicros: -1, nextPhaseEstimateMicros: 1 })).toThrow();
    expect(() => evaluateCapBoundary({ capMicros: M(10), spentSoFarMicros: 1, nextPhaseEstimateMicros: Infinity })).toThrow();
  });

  test('non-integer micro inputs throw', () => {
    expect(() => evaluateCapBoundary({ capMicros: 5000000.5, spentSoFarMicros: 0, nextPhaseEstimateMicros: 0 })).toThrow();
  });
});
