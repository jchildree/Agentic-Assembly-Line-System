'use strict';

const { HttpError } = require('./http-error');

const AMOUNT_RE = /^\d{1,6}(\.\d{1,2})?$/;
const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

function toCentsExact(s) {
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

function parseTopUp(body, { minTopUpUsd, maxTopUpUsd }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  const raw = body.amountUsd;
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    throw new HttpError(400, 'amountUsd is required');
  }
  const s = String(raw);
  if (!AMOUNT_RE.test(s)) {
    throw new HttpError(400, 'amountUsd must be a positive dollar amount with at most 2 decimals');
  }
  const cents = toCentsExact(s);
  const minCents = Math.round(minTopUpUsd * 100);
  const maxCents = Math.round(maxTopUpUsd * 100);
  if (cents < minCents) throw new HttpError(400, 'amountUsd is below the minimum top-up of $' + minTopUpUsd);
  if (cents > maxCents) throw new HttpError(400, 'amountUsd is above the maximum top-up of $' + maxTopUpUsd);

  const key = body.idempotencyKey;
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    throw new HttpError(400, 'idempotencyKey is required (16-64 chars of A-Z a-z 0-9 _ -)');
  }
  return { amountUsd: cents / 100, cents, idempotencyKey: key };
}

module.exports = { parseTopUp };
