'use strict';

// App-composition support (Phase 10 local container): a tiny file-backed map
// between a Stripe customer id and a tenant id, plus the tenant's current sub
// tier. The Stripe webhook resolves customer -> tenant through this store
// (resolveTenant) and writes the tier on subscription events (setTier).
//
// This is the LOCAL/dev persistence: a single JSON file on a mounted volume.
// In production this is a row in the tenants table behind the data-access
// layer (ADR-021); the shape here is intentionally the same minimal contract
// the webhook handler depends on, so swapping the backing store is a drop-in.

const fs = require('fs');
const path = require('path');

const { createTenantContext } = require('./tenant-scope');

function createTenantStore(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    throw new Error('filePath is required (tenant store JSON path)');
  }

  function load() {
    if (!fs.existsSync(filePath)) return { byCustomer: {}, tiers: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return {
        byCustomer: parsed.byCustomer || {},
        tiers: parsed.tiers || {},
      };
    } catch (err) {
      throw new Error('tenant store is corrupt (' + filePath + '): ' + err.message);
    }
  }

  function save(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  }

  // Register (or re-register) the customer -> tenant mapping. Used by signup /
  // the dev JWT minter so a later webhook can resolve the tenant.
  function linkCustomer(customerId, tenantId) {
    if (typeof customerId !== 'string' || customerId.length === 0) {
      throw new Error('customerId is required');
    }
    // Validate the slug up front (fail closed) before persisting.
    createTenantContext(tenantId);
    const data = load();
    data.byCustomer[customerId] = tenantId;
    save(data);
    return { customerId, tenantId };
  }

  // Webhook contract: customer id -> a fail-closed tenant context, or null.
  // Returning null makes the webhook handler throw (fail closed) and Stripe
  // retry, rather than silently dropping a paid event.
  function resolveTenant(customerId) {
    const data = load();
    const tenantId = data.byCustomer[customerId];
    if (typeof tenantId !== 'string' || tenantId.length === 0) return null;
    return createTenantContext(tenantId);
  }

  // Webhook contract: persist the current sub tier for a tenant on a
  // customer.subscription.* event.
  function setTier(tenantContext, { status, subscription } = {}) {
    const data = load();
    data.tiers[tenantContext.tenantId] = {
      status: status || null,
      priceId: subscription && subscription.items && subscription.items.data &&
        subscription.items.data[0] && subscription.items.data[0].price &&
        subscription.items.data[0].price.id || null,
      updatedAt: new Date().toISOString(),
    };
    save(data);
    return data.tiers[tenantContext.tenantId];
  }

  function tierOf(tenantId) {
    const data = load();
    return data.tiers[tenantId] || null;
  }

  function customerIdFor(tenantId) {
    const data = load();
    const entry = Object.entries(data.byCustomer).find(([, t]) => t === tenantId);
    return entry ? entry[0] : null;
  }

  return { linkCustomer, resolveTenant, setTier, tierOf, customerIdFor };
}

module.exports = { createTenantStore };
