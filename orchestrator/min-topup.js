'use strict';

// ADR-022/Q14 minimum top-up gate. Pure validator applied BEFORE the Stripe
// createTopUp call; it makes no Stripe call and no wallet change. Inputs are
// owner/customer USD at this boundary; the comparison and the returned amount
// are integer micros.

const { isFiniteNumber, toMicros } = require('./money-math');

function validateTopUp({ amountUsd, minTopUpUsd } = {}) {
  if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
    throw new Error('amountUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(minTopUpUsd) || minTopUpUsd <= 0) {
    throw new Error('minTopUpUsd must be a finite number > 0');
  }
  const amountMicros = toMicros(amountUsd);
  if (amountMicros < toMicros(minTopUpUsd)) {
    return { ok: false, reason: 'below minimum top-up of $' + minTopUpUsd, amountMicros };
  }
  return { ok: true, amountMicros };
}

module.exports = { validateTopUp };
