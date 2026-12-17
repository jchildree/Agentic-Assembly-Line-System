'use strict';

// Money in this module is integer micro-dollars: 1 micro = 1e-6 USD.
// Rounding is half away from zero (-1.5 -> -2, 1.5 -> 2, -0.5 -> -1).
// Math.floor(x + 0.5) is NOT used: it is wrong for large odd integers and
// for values just below .5 that the float product pushes up.
// Each product is rounded to 15 significant digits first to strip binary
// noise (e.g. 0.0000005 * 1e6 may be 0.49999999999999994).

const MICROS_PER_USD = 1000000;

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function assertNumber(value, name) {
  if (typeof value !== 'number') {
    throw new TypeError(name + ' must be a number');
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(name + ' must be finite');
  }
}

function assertSafeMicros(value, name) {
  if (typeof value !== 'number') {
    throw new TypeError(name + ' must be a number');
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(name + ' must be a safe integer micro-dollar value');
  }
}

function roundHalfAwayFromZero(x, name) {
  const c = Number(x.toPrecision(15));
  const abs = Math.abs(c);
  const floor = Math.floor(abs);
  const r = abs - floor >= 0.5 ? floor + 1 : floor;
  if (!Number.isSafeInteger(r)) {
    throw new RangeError(name + ' result is outside the safe integer range');
  }
  if (r === 0) {
    return 0;
  }
  return c < 0 ? -r : r;
}

function toMicros(usd) {
  assertNumber(usd, 'usd');
  return roundHalfAwayFromZero(usd * MICROS_PER_USD, 'toMicros');
}

function fromMicros(micros) {
  assertSafeMicros(micros, 'micros');
  const sign = micros < 0 ? '-' : '';
  const abs = Math.abs(micros);
  const frac = abs % MICROS_PER_USD;
  const whole = (abs - frac) / MICROS_PER_USD;
  return sign + String(whole) + '.' + String(frac).padStart(6, '0');
}

function mulMicros(micros, factor) {
  assertSafeMicros(micros, 'micros');
  assertNumber(factor, 'factor');
  return roundHalfAwayFromZero(micros * factor, 'mulMicros');
}

function isMicros(value) {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function applyMargin(micros, multiplier) {
  assertSafeMicros(micros, 'micros');
  assertNumber(multiplier, 'multiplier');
  if (multiplier < 1) {
    throw new RangeError('multiplier must be >= 1');
  }
  return roundHalfAwayFromZero(micros * multiplier, 'applyMargin');
}

module.exports = { MICROS_PER_USD, round2, isFiniteNumber, isMicros, toMicros, fromMicros, mulMicros, applyMargin };
