'use strict';

// Storage contract for ledger and tenant state (ADR-0002 section 3).
//
// Every method is async so the file backend and the Postgres (Neon) backend
// satisfy the same contract. Every method that takes a tenant context validates
// it through tenant-scope.js and rejects with TenantScopeError when it is
// missing or malformed (fail closed). A raw tenant-id string is never accepted.
//
// Money is integer micro-dollars (1 USD = 1000000 micros), helpers in
// orchestrator/money-math.js (toMicros / fromMicros). Floats never cross this
// boundary.
//
// LedgerStore (tenantCtx is the first argument of every method):
//   creditWallet(tenantCtx, { amountMicros, stripeRef, idemKey })
//     -> { balanceMicros }. amountMicros: safe integer > 0. idemKey: non-empty
//        string. A repeated idemKey for the same tenant is a no-op that returns
//        the current balance (Stripe webhook retries).
//   debitWallet(tenantCtx, { provider, model, tokensIn, tokensOut,
//                            providerCostMicros, marginMultiplier, runId })
//     -> { balanceMicros }. providerCostMicros: safe integer >= 0.
//        marginMultiplier: finite number >= 1. Charge = Math.round(cost * margin).
//        No balance check (same as the legacy wallet).
//   balanceOf(tenantCtx) -> integer micros. 0 when the tenant has no rows.
//   hasSufficientBalance(tenantCtx, requiredMicros) -> boolean (inclusive).
//   appendLedger(tenantCtx, entry) -> undefined. tenant_id is forced from ctx.
//   readLedger(tenantCtx) -> rows for this tenant only.
//   recordRun(tenantCtx, { runId, status }) -> { runId, status }.
//   listRuns(tenantCtx) -> [{ runId, status, timestamp }] in append order.
//
// TenantStore:
//   resolveTenantByStripeCustomer(customerId) -> tenantCtx | null.
//     Takes no tenant context: it is the Stripe webhook entry point. Unknown
//     customers return null (the caller decides to fail the webhook).
//   upsertStripeCustomer(tenantCtx, customerId) -> { customerId, tenantId }.
//   setTier(tenantCtx, { status, subscription }) -> { status, priceId, updatedAt }.
//   tierOf(tenantCtx) -> { status, priceId, updatedAt } | null.

const LEDGER_METHODS = Object.freeze([
  'creditWallet',
  'debitWallet',
  'balanceOf',
  'hasSufficientBalance',
  'appendLedger',
  'readLedger',
  'recordRun',
  'listRuns',
]);

const TENANT_METHODS = Object.freeze([
  'resolveTenantByStripeCustomer',
  'upsertStripeCustomer',
  'setTier',
  'tierOf',
]);

function assertStoreShape(backend) {
  if (backend == null || typeof backend !== 'object') {
    throw new Error('storage backend must be an object');
  }
  const missing = [];
  const parts = [
    ['ledger', LEDGER_METHODS],
    ['tenants', TENANT_METHODS],
  ];
  for (const [part, methods] of parts) {
    const target = backend[part];
    for (const name of methods) {
      if (target == null || typeof target[name] !== 'function') {
        missing.push(part + '.' + name);
      }
    }
  }
  if (missing.length > 0) {
    throw new Error('storage backend is missing: ' + missing.join(', '));
  }
  return backend;
}

module.exports = { LEDGER_METHODS, TENANT_METHODS, assertStoreShape };
