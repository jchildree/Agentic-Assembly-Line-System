'use strict';

// ADR-022 Phase 10 Task 4b: Stripe webhook handler (billing-integrity core).
// Receives an ALREADY-VERIFIED Stripe event (signature verification happens at
// the HTTP edge via the adapter's verifyWebhook, NOT here) and acts on it:
//   - credits the tenant wallet on a successful top-up payment_intent;
//   - flips the subscription tier on customer.subscription.* events.
// Idempotency is keyed on the Stripe EVENT id (event.id), so a replayed webhook
// delivery credits the wallet only once. Fail closed: a credit-worthy or
// tier-changing event whose customer maps to no tenant throws, so the endpoint
// returns non-2xx and Stripe retries rather than silently dropping the event.

async function handleStripeEvent(event, deps = {}) {
  if (!event || typeof event.id !== 'string' || event.id.length === 0) {
    throw new Error('stripe event is missing a string id');
  }
  if (typeof event.type !== 'string' || event.type.length === 0) {
    throw new Error('stripe event is missing a string type');
  }

  const { baseRunsDir, resolveTenant, wallet, setTier } = deps;
  const object = (event.data && event.data.object) || {};

  if (event.type === 'payment_intent.succeeded') {
    const pi = object;
    const kind = pi.metadata && pi.metadata.kind;
    if (kind !== 'topup') {
      return { action: 'ignored', reason: 'non-topup payment_intent' };
    }

    const customerId = pi.customer;
    const tenant = await resolveTenant(customerId);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for topup payment_intent customer (fail closed): ' +
          JSON.stringify(customerId)
      );
    }

    // Stripe guarantees one of amount_received / amount on a succeeded intent.
    // If both were somehow absent, amountMicros is NaN and creditWallet rejects it
    // (fail closed) -- a malformed event never produces a silent bad credit.
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    const amountMicros = cents * 10000;

    await wallet.creditWallet(baseRunsDir, tenant, {
      amountMicros,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountMicros };
  }

  if (event.type.indexOf('customer.subscription.') === 0) {
    const sub = object;
    const tenant = await resolveTenant(sub.customer);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for subscription event customer (fail closed): ' +
          JSON.stringify(sub.customer)
      );
    }

    await setTier(tenant, { status: sub.status, subscription: sub });

    return { action: 'tier_updated', tenantId: tenant.tenantId, status: sub.status };
  }

  return { action: 'ignored', reason: 'unhandled type', type: event.type };
}

module.exports = { handleStripeEvent };
