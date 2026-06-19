'use strict';

// ADR-022/Q14 minimum top-up gate. Pure validator applied BEFORE the Stripe
// createTopUp call; it makes no Stripe call and no wallet change.

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function validateTopUp({ amountUsd, minTopUpUsd } = {}) {
  if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
    throw new Error('amountUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(minTopUpUsd) || minTopUpUsd <= 0) {
    throw new Error('minTopUpUsd must be a finite number > 0');
  }
  if (amountUsd < minTopUpUsd) {
    return { ok: false, reason: 'below minimum top-up of $' + minTopUpUsd };
  }
  return { ok: true };
}

module.exports = { validateTopUp };
