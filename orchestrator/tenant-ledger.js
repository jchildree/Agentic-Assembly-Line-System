'use strict';

// ADR-021 Tenant Isolation Model: structural, fail-closed tenant scoping.
// Wraps the plain ledger (ledger.js) so every per-tenant ledger access is
// namespaced by tenant_id. Access without a resolved tenant context throws
// rather than touching unscoped data.

const path = require('path');

const ledger = require('./ledger');
const { createTenantContext, TenantScopeError } = require('./tenant-scope');

// Fail closed: only accept a value shaped like a createTenantContext() result.
// A raw tenant-id string is rejected on purpose -- callers must resolve a
// context first.
function requireTenantContext(tenantContext) {
  if (
    tenantContext == null ||
    typeof tenantContext !== 'object' ||
    typeof tenantContext.tenantId !== 'string' ||
    tenantContext.tenantId.length === 0
  ) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  // Re-validate the slug via the single source of truth (ADR-021). A hand-built
  // context that bypassed createTenantContext could carry an unsafe slug (e.g.
  // a traversal token like '../evil'); createTenantContext throws
  // TenantScopeError on any non-filesystem-safe slug, closing that hole.
  const validated = createTenantContext(tenantContext.tenantId);
  return validated.tenantId;
}

function scopedRunsDir(baseRunsDir, tenantId) {
  return path.join(baseRunsDir, tenantId);
}

function appendTenantLedgerEntry(baseRunsDir, tenantContext, entry) {
  const tenantId = requireTenantContext(tenantContext);
  // Context tenant_id wins -- spread the caller entry first so it cannot
  // override the structural tenant_id.
  const scopedEntry = { ...entry, tenant_id: tenantId };
  ledger.appendLedgerEntry(scopedRunsDir(baseRunsDir, tenantId), scopedEntry);
}

function readTenantLedger(baseRunsDir, tenantContext) {
  const tenantId = requireTenantContext(tenantContext);
  const rows = ledger.readLedger(scopedRunsDir(baseRunsDir, tenantId));
  // Defense in depth: drop any row that is not this tenant's.
  return rows.filter(row => row && row.tenant_id === tenantId);
}

module.exports = { appendTenantLedgerEntry, readTenantLedger };
