'use strict';

const Stripe = require('stripe');

const HARNESS_API_KEY = 'sk_test_billing_harness_no_network';

function signStripePayload(rawBody, secret, timestampSec) {
  if (typeof rawBody !== 'string') throw new Error('rawBody must be the exact string sent on the wire');
  if (typeof secret !== 'string' || secret.length === 0) throw new Error('secret is required');
  const stripe = new Stripe(HARNESS_API_KEY);
  const opts = { payload: rawBody, secret };
  if (timestampSec !== undefined) opts.timestamp = timestampSec;
  return stripe.webhooks.generateTestHeaderString(opts);
}

module.exports = { signStripePayload };
