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

const { createTenantContext } = require('./tenant-scope');
const { isMicros } = require('./money-math');

async function handleStripeEvent(event, { store } = {}) {
  if (!event || typeof event.id !== 'string' || event.id.length === 0) {
    throw new Error('stripe event is missing a string id');
  }
  if (typeof event.type !== 'string' || event.type.length === 0) {
    throw new Error('stripe event is missing a string type');
  }

  if (!store || !store.ledger || !store.tenants) {
    throw new Error('store with ledger and tenants is required');
  }

  const object = (event.data && event.data.object) || {};

  if (event.type === 'payment_intent.succeeded') {
    const pi = object;
    const kind = pi.metadata && pi.metadata.kind;
    if (kind !== 'topup') {
      return { action: 'ignored', reason: 'non-topup payment_intent' };
    }

    const customerId = pi.customer;
    const tenant = await store.tenants.resolveTenantByStripeCustomer(customerId);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for topup payment_intent customer (fail closed): ' +
          JSON.stringify(customerId)
      );
    }

    const metaTenantId = pi.metadata && pi.metadata.tenant_id;
    if (typeof metaTenantId !== 'string' || metaTenantId.length === 0) {
      throw new Error('topup payment_intent has no metadata.tenant_id (fail closed)');
    }
    let metaTenant;
    try {
      metaTenant = createTenantContext(metaTenantId);
    } catch {
      throw new Error('topup payment_intent metadata.tenant_id is invalid (fail closed)');
    }
    if (metaTenant.tenantId !== tenant.tenantId) {
      throw new Error(
        'topup tenant mismatch (fail closed): customer maps to ' + tenant.tenantId +
          ' but metadata says ' + metaTenantId
      );
    }

    if (pi.currency !== 'usd') {
      throw new Error('topup currency must be usd (fail closed): ' + JSON.stringify(pi.currency));
    }
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    if (!Number.isSafeInteger(cents) || cents <= 0) {
      throw new Error('topup amount must be a positive integer cents value (fail closed)');
    }
    const amountMicros = cents * 10000;
    if (!isMicros(amountMicros)) {
      throw new Error('topup amount out of range (fail closed)');
    }

    await store.ledger.creditWallet(tenant, {
      amountMicros,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountMicros };
  }

  if (event.type === 'checkout.session.completed') {
    // The wallet is credited by payment_intent.succeeded alone. Crediting here too
    // would double-credit the same payment (different event ids defeat the idemKey).
    return { action: 'ignored', reason: 'credited via payment_intent.succeeded' };
  }

  if (event.type.indexOf('customer.subscription.') === 0) {
    const sub = object;
    const tenant = await store.tenants.resolveTenantByStripeCustomer(sub.customer);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for subscription event customer (fail closed): ' +
          JSON.stringify(sub.customer)
      );
    }

    await store.tenants.setTier(tenant, { status: sub.status, subscription: sub });

    return { action: 'tier_updated', tenantId: tenant.tenantId, status: sub.status };
  }

  return { action: 'ignored', reason: 'unhandled type', type: event.type };
}

module.exports = { handleStripeEvent };
