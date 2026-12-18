'use strict';

// Postgres-backed tenant store (ADR-021 tenant isolation, ADR-022 billing).
// Replaces the flat-file orchestrator/tenant-store.js on the hosted path.
// Every method is async. resolveTenantByStripeCustomer is fail closed: an
// unmapped or malformed customer id resolves to null, never to another tenant.

const { createTenantContext } = require('../tenant-scope');

const SQL_INSERT_TENANT =
  'INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING';

// Re-linking to a different tenant matches zero rows (the WHERE fails), so the
// caller refuses. A customer can never move tenants.
const SQL_UPSERT_CUSTOMER =
  'INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ($1, $2) ' +
  'ON CONFLICT (stripe_customer_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id ' +
  'WHERE stripe_customers.tenant_id = EXCLUDED.tenant_id RETURNING tenant_id';

const SQL_TENANT_BY_CUSTOMER =
  'SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = $1';

const SQL_SET_TIER =
  'UPDATE tenants SET tier = $2, updated_at = now() WHERE tenant_id = $1 RETURNING tenant_id, tier, updated_at';

const SQL_TIER = 'SELECT tier, updated_at FROM tenants WHERE tenant_id = $1';

const SQL_CUSTOMER_FOR_TENANT =
  'SELECT stripe_customer_id FROM stripe_customers WHERE tenant_id = $1 ORDER BY created_at LIMIT 1';

function createPgTenantStore(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('pool with query() is required');
  }

  async function linkCustomer(customerId, tenantId) {
    if (typeof customerId !== 'string' || customerId.length === 0) {
      throw new Error('customerId is required');
    }
    createTenantContext(tenantId);
    await pool.query(SQL_INSERT_TENANT, [tenantId]);
    const { rows } = await pool.query(SQL_UPSERT_CUSTOMER, [customerId, tenantId]);
    if (rows.length === 0) {
      throw new Error('customer is already mapped to another tenant (refusing to rebind)');
    }
    return { customerId, tenantId };
  }

  async function resolveTenantByStripeCustomer(customerId) {
    if (typeof customerId !== 'string' || customerId.length === 0) return null;
    const { rows } = await pool.query(SQL_TENANT_BY_CUSTOMER, [customerId]);
    if (rows.length === 0) return null;
    return createTenantContext(rows[0].tenant_id);
  }

  async function setTier(tenantContext, { status } = {}) {
    if (!tenantContext || typeof tenantContext.tenantId !== 'string') {
      throw new Error('tenant context is required');
    }
    if (typeof status !== 'string' || status.length === 0) {
      throw new Error('subscription status is required to set tier');
    }
    const { rows } = await pool.query(SQL_SET_TIER, [tenantContext.tenantId, status]);
    if (rows.length === 0) {
      throw new Error('no tenant row for tier update (fail closed): ' + tenantContext.tenantId);
    }
    return { status: rows[0].tier, updatedAt: rows[0].updated_at };
  }

  async function tierOf(tenantId) {
    const { rows } = await pool.query(SQL_TIER, [tenantId]);
    if (rows.length === 0) return null;
    return { status: rows[0].tier, updatedAt: rows[0].updated_at };
  }

  async function customerIdFor(tenantId) {
    const { rows } = await pool.query(SQL_CUSTOMER_FOR_TENANT, [tenantId]);
    return rows.length === 0 ? null : rows[0].stripe_customer_id;
  }

  return {
    linkCustomer,
    resolveTenantByStripeCustomer,
    resolveTenant: resolveTenantByStripeCustomer,
    setTier,
    tierOf,
    customerIdFor,
  };
}

module.exports = { createPgTenantStore };
