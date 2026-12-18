'use strict';

// ADR-022 Stripe webhook HTTP edge. Verifies the Stripe signature over the RAW
// request body via the injected adapter, then dispatches the VERIFIED event to
// handleStripeEvent. Framework-agnostic: the caller (an express/http route wired
// at app composition) MUST pass the raw, unparsed body -- Stripe signature
// verification fails on a re-serialized body.
//
// Returns { status, body }:
//   400 -> bad/invalid signature; the event is not trusted, do NOT retry.
//   500 -> verified but processing failed (e.g. unresolved tenant); Stripe
//          retries, which is correct since the wallet credit is idempotent on
//          the event id (handleStripeEvent), so a retry never double-credits.
//   200 -> handled.

const { handleStripeEvent } = require('./stripe-webhook');

function createStripeWebhookHandler({ adapter, store } = {}) {
  if (!adapter || typeof adapter.verifyWebhook !== 'function') {
    throw new Error('adapter with verifyWebhook is required');
  }
  if (!store || !store.ledger || !store.tenants) {
    throw new Error('store with ledger and tenants is required');
  }

  return async function handleWebhookRequest(rawBody, signatureHeader) {
    let event;
    try {
      event = adapter.verifyWebhook(rawBody, signatureHeader);
    } catch (err) {
      return { status: 400, body: { error: 'invalid signature' } };
    }
    try {
      const result = await handleStripeEvent(event, { store });
      return { status: 200, body: result };
    } catch (err) {
      console.error('[AAL] webhook processing failed:', err);
      return { status: 500, body: { error: 'processing failed' } };
    }
  };
}

module.exports = { createStripeWebhookHandler };
