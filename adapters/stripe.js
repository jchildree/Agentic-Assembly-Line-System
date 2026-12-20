'use strict';

// ADR-022 Metered Reseller Billing -- thin adapter seam over the Stripe SDK.
// The rest of the code depends on THIS interface, not on Stripe directly. The
// Stripe client is injected (constructor arg) so tests pass a mock and no real
// `stripe` package is needed. This adapter has NO business logic and makes NO
// money decisions -- it only: converts USD floats to integer cents, shapes the
// Stripe API calls, passes through idempotency keys, and verifies webhook
// signatures.

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function requireString(value, name) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(name + ' is required (non-empty string)');
  }
}

// Convert a USD float to integer cents. Math.round avoids float drift so
// 19.99 -> 1999 and 0.1 + 0.2 -> 30, not 30.000000000000004.
function toCents(usd) {
  return Math.round(usd * 100);
}

function createStripeAdapter(client, options = {}) {
  if (!client) {
    throw new Error('client is required (an injected Stripe-shaped object)');
  }

  const webhookSecret = options.webhookSecret;
  const currency = options.currency || 'usd';
  const allowOffSession = options.allowOffSession === true;

  function requirePositiveMoney(amount, name) {
    if (!isFiniteNumber(amount) || amount <= 0) {
      throw new Error(name + ' must be a finite number > 0');
    }
  }

  function requireNonNegativeMoney(amount, name) {
    if (!isFiniteNumber(amount) || amount < 0) {
      throw new Error(name + ' must be a finite number >= 0');
    }
  }

  function createCustomer({ tenantId, idemKey } = {}) {
    requireString(tenantId, 'tenantId');
    requireString(idemKey, 'idemKey');
    return client.customers.create(
      { metadata: { tenant_id: tenantId } },
      { idempotencyKey: idemKey }
    );
  }

  function createTopUpCheckoutSession({ tenantId, customerId, cents, successUrl, cancelUrl, idemKey } = {}) {
    requireString(tenantId, 'tenantId');
    requireString(customerId, 'customerId');
    requireString(successUrl, 'successUrl');
    requireString(cancelUrl, 'cancelUrl');
    requireString(idemKey, 'idemKey');
    if (!Number.isSafeInteger(cents) || cents <= 0) {
      throw new Error('cents must be a positive safe integer');
    }
    const metadata = { kind: 'topup', tenant_id: tenantId };
    return client.checkout.sessions.create(
      {
        mode: 'payment',
        customer: customerId,
        client_reference_id: tenantId,
        line_items: [{
          quantity: 1,
          price_data: { currency, unit_amount: cents, product_data: { name: 'AAL wallet top-up' } },
        }],
        payment_intent_data: { metadata: { ...metadata } },
        metadata,
        success_url: successUrl,
        cancel_url: cancelUrl,
      },
      { idempotencyKey: idemKey }
    );
  }

  function startSubscription({ customerId, priceId, idemKey } = {}) {
    requireString(customerId, 'customerId');
    requireString(priceId, 'priceId');
    requireString(idemKey, 'idemKey');

    return client.subscriptions.create(
      { customer: customerId, items: [{ price: priceId }] },
      { idempotencyKey: idemKey }
    );
  }

  // TEST-ONLY: off-session confirm with a saved payment method. Not wired in production.
  function createTopUp({ customerId, amountUsd, paymentMethodId, idemKey } = {}) {
    if (!allowOffSession) {
      throw new Error('off-session top-up is disabled (test-only; production uses Checkout Sessions)');
    }
    requirePositiveMoney(amountUsd, 'amountUsd');
    requireString(customerId, 'customerId');
    requireString(paymentMethodId, 'paymentMethodId');
    requireString(idemKey, 'idemKey');

    return client.paymentIntents.create(
      {
        amount: toCents(amountUsd),
        currency,
        customer: customerId,
        payment_method: paymentMethodId,
        off_session: true,
        confirm: true,
        metadata: { kind: 'topup' },
      },
      { idempotencyKey: idemKey }
    );
  }

  function authorizeRun({ customerId, capUsd, paymentMethodId, idemKey } = {}) {
    requirePositiveMoney(capUsd, 'capUsd');
    requireString(customerId, 'customerId');
    requireString(paymentMethodId, 'paymentMethodId');
    requireString(idemKey, 'idemKey');

    return client.paymentIntents.create(
      {
        amount: toCents(capUsd),
        currency,
        customer: customerId,
        payment_method: paymentMethodId,
        capture_method: 'manual',
        confirm: true,
        metadata: { kind: 'run_hold' },
      },
      { idempotencyKey: idemKey }
    );
  }

  function captureRun({ paymentIntentId, actualUsd } = {}) {
    requireNonNegativeMoney(actualUsd, 'actualUsd');
    requireString(paymentIntentId, 'paymentIntentId');

    // Stripe releases the uncaptured remainder of the hold automatically.
    return client.paymentIntents.capture(paymentIntentId, {
      amount_to_capture: toCents(actualUsd),
    });
  }

  function verifyWebhook(rawBody, signatureHeader) {
    if (typeof webhookSecret !== 'string' || webhookSecret.length === 0) {
      throw new Error('webhookSecret was not provided to createStripeAdapter');
    }
    // Let constructEvent throw on a bad signature -- a failed verification MUST
    // propagate. Do not catch/swallow.
    return client.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
  }

  return {
    startSubscription,
    createCustomer,
    createTopUpCheckoutSession,
    createTopUp,
    authorizeRun,
    captureRun,
    verifyWebhook,
  };
}

module.exports = { createStripeAdapter };
