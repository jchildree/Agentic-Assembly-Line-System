'use strict';

// Dev-only helper: mint an HS256 JWT carrying { tenant_id, sub_tier } and link a
// Stripe customer id to that tenant in the local tenant store, so the webhook
// can resolve customer -> tenant. NEVER use in production -- real tokens come
// from the OAuth / magic-link issuer (Q10), not this script.
//
//   node scripts/mint-dev-jwt.js <tenant_id> [stripe_customer_id] [sub_tier]
//
// Reads JWT_SECRET, JWT_ALG (default HS256), AAL_RUNS_DIR, AAL_TENANT_STORE.

const path = require('path');
const jwt = require('jsonwebtoken');
const { createTenantContext } = require('../orchestrator/tenant-scope');
const { createTenantStore } = require('../orchestrator/tenant-store');

function main() {
  const [tenantId, customerId, tier] = process.argv.slice(2);
  if (!tenantId) {
    console.error('usage: node scripts/mint-dev-jwt.js <tenant_id> [stripe_customer_id] [sub_tier]');
    process.exit(1);
  }
  createTenantContext(tenantId);

  const secret = process.env.JWT_SECRET || 'dev-insecure-secret';
  const alg = process.env.JWT_ALG || 'HS256';
  const runsDir = process.env.AAL_RUNS_DIR || 'runs';
  const storePath = process.env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json');

  if (customerId) {
    createTenantStore(storePath).linkCustomer(customerId, tenantId);
    console.error('[mint] linked customer ' + customerId + ' -> tenant ' + tenantId);
  }

  const token = jwt.sign(
    { tenant_id: tenantId, sub_tier: tier || 'dev' },
    secret,
    { algorithm: alg, expiresIn: '12h' }
  );
  process.stdout.write(token + '\n');
}

main();
