'use strict';

const m = require('../money-math');

describe('round2 and isFiniteNumber (unchanged behaviour)', () => {
  test('round2 keeps two-decimal behaviour', () => {
    expect(m.round2(1.005)).toBe(1.01);
    expect(m.round2(2.5)).toBe(2.5);
  });

  test('isFiniteNumber rejects NaN and strings, accepts finite numbers', () => {
    expect(m.isFiniteNumber(NaN)).toBe(false);
    expect(m.isFiniteNumber('1')).toBe(false);
    expect(m.isFiniteNumber(3)).toBe(true);
  });
});

describe('toMicros', () => {
  test('whole and fractional dollars convert exactly', () => {
    expect(m.toMicros(0)).toBe(0);
    expect(m.toMicros(1)).toBe(1000000);
    expect(m.toMicros(12.345678)).toBe(12345678);
    expect(m.toMicros(0.1 + 0.2)).toBe(300000);
  });

  test('0.000001 USD is exactly 1 micro', () => {
    expect(m.toMicros(0.000001)).toBe(1);
  });

  test('half-up boundary at 0.5 micro', () => {
    expect(m.toMicros(0.0000005)).toBe(1);
    expect(m.toMicros(0.0000004)).toBe(0);
    expect(m.toMicros(0.0000004999)).toBe(0);
  });

  test('1.5 micro rounds to 2 and 2.5 micro rounds to 3', () => {
    expect(m.toMicros(0.0000015)).toBe(2);
    expect(m.toMicros(0.0000025)).toBe(3);
  });

  test('negative values round half away from zero', () => {
    expect(m.toMicros(-0.0000005)).toBe(-1);
    expect(m.toMicros(-0.0000015)).toBe(-2);
    expect(m.toMicros(-1.5)).toBe(-1500000);
  });

  test('tiny negative amount rounds to +0, not -0', () => {
    expect(Object.is(m.toMicros(-0.0000004), 0)).toBe(true);
  });
});

describe('guard failures', () => {
  test('toMicros rejects NaN and Infinity with RangeError', () => {
    expect(() => m.toMicros(NaN)).toThrow(RangeError);
    expect(() => m.toMicros(Infinity)).toThrow(RangeError);
  });

  test('toMicros rejects non-number input with TypeError', () => {
    expect(() => m.toMicros('1')).toThrow(TypeError);
  });

  test('toMicros rejects results outside the safe integer range', () => {
    expect(() => m.toMicros(1e300)).toThrow(RangeError);
  });

  test('fromMicros rejects non-integers, unsafe integers, and non-numbers', () => {
    expect(() => m.fromMicros(1.5)).toThrow(RangeError);
    expect(() => m.fromMicros(NaN)).toThrow(RangeError);
    expect(() => m.fromMicros(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
    expect(() => m.fromMicros('5')).toThrow(TypeError);
  });

  test('mulMicros rejects non-finite factor, non-integer micros, unsafe results', () => {
    expect(() => m.mulMicros(10, NaN)).toThrow(RangeError);
    expect(() => m.mulMicros(1.5, 2)).toThrow(RangeError);
    expect(() => m.mulMicros(Number.MAX_SAFE_INTEGER, 2)).toThrow(RangeError);
    expect(() => m.mulMicros(10, '2')).toThrow(TypeError);
  });

  test('applyMargin rejects multiplier below 1, non-finite, and non-integer micros', () => {
    expect(() => m.applyMargin(100, 0.99)).toThrow(RangeError);
    expect(() => m.applyMargin(100, -1)).toThrow(RangeError);
    expect(() => m.applyMargin(100, NaN)).toThrow(RangeError);
    expect(() => m.applyMargin(1.5, 1.5)).toThrow(RangeError);
  });
});

describe('fromMicros', () => {
  test('formats micros as an exact 6-digit decimal string', () => {
    expect(m.fromMicros(0)).toBe('0.000000');
    expect(m.fromMicros(1)).toBe('0.000001');
    expect(m.fromMicros(1500000)).toBe('1.500000');
  });

  test('negative values keep a leading minus sign', () => {
    expect(m.fromMicros(-1)).toBe('-0.000001');
    expect(m.fromMicros(-2500000)).toBe('-2.500000');
  });

  test('largest safe integer formats without float error', () => {
    expect(m.fromMicros(Number.MAX_SAFE_INTEGER)).toBe('9007199254.740991');
  });
});

describe('mulMicros', () => {
  test('exact multiplication returns integer micros', () => {
    expect(m.mulMicros(1000000, 1.5)).toBe(1500000);
    expect(m.mulMicros(5, 0)).toBe(0);
  });

  test('half-up rounding on the product', () => {
    expect(m.mulMicros(1, 0.5)).toBe(1);
    expect(m.mulMicros(3, 0.5)).toBe(2);
    expect(m.mulMicros(7, 0.1)).toBe(1);
  });

  test('negative products round half away from zero', () => {
    expect(m.mulMicros(-3, 0.5)).toBe(-2);
  });
});

describe('applyMargin', () => {
  test('multiplies cost by the margin multiplier', () => {
    expect(m.applyMargin(1000000, 1.5)).toBe(1500000);
    expect(m.applyMargin(3, 2)).toBe(6);
    expect(m.applyMargin(750000, 1.5)).toBe(1125000);
  });

  test('half-up rounding', () => {
    expect(m.applyMargin(1, 1.5)).toBe(2);
  });

  test('zero cost is zero and multiplier 1 is identity', () => {
    expect(m.applyMargin(0, 3)).toBe(0);
    expect(m.applyMargin(100, 1)).toBe(100);
  });

  test('negative cost keeps sign and rounds half away from zero', () => {
    expect(m.applyMargin(-1, 1.5)).toBe(-2);
  });

  test('monotone non-decreasing in micros', () => {
    expect(m.applyMargin(10, 1.5)).toBeLessThanOrEqual(m.applyMargin(11, 1.5));
  });
});

describe('isMicros', () => {
  test('true only for safe integers', () => {
    expect(m.isMicros(12500000)).toBe(true);
    expect(m.isMicros(-1)).toBe(true);
    expect(m.isMicros(1.5)).toBe(false);
    expect(m.isMicros('1')).toBe(false);
    expect(m.isMicros(NaN)).toBe(false);
  });
  test('MICROS_PER_USD exported', () => {
    expect(m.MICROS_PER_USD).toBe(1000000);
  });
});
