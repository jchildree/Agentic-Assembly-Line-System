'use strict';

// ADR-021 Tenant Isolation Model: structural, fail-closed tenant scoping.
// Every vault-relative path for a tenant MUST be produced through a tenant
// context. There is no other supported way to build a tenant path, so a caller
// cannot accidentally emit an unscoped or cross-tenant path.

// Filesystem-safe slug: leading alphanumeric, then alphanumeric / dash / underscore.
// No spaces, no separators, no dots -- keeps vault/<tenant_id>/ paths quote-safe
// (ADR-013) and blocks traversal tokens.
const SAFE_TENANT_ID = /^[a-z0-9][a-z0-9_-]*$/i;

class TenantScopeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

const issued = new WeakSet();

function createTenantContext(tenantId) {
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new TenantScopeError('tenant id is required (fail closed)');
  }
  if (!SAFE_TENANT_ID.test(tenantId)) {
    throw new TenantScopeError(
      'tenant id is not a filesystem-safe slug: ' + JSON.stringify(tenantId)
    );
  }

  function scopedPath(relativePath) {
    if (typeof relativePath !== 'string' || relativePath.length === 0) {
      throw new TenantScopeError('relative path is required (fail closed)');
    }
    const normalized = relativePath.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[a-z]:\//i.test(normalized)) {
      throw new TenantScopeError('absolute paths are not permitted: ' + relativePath);
    }
    if (normalized.split('/').some(seg => seg === '..' || seg === '.')) {
      throw new TenantScopeError('path traversal segment is not permitted: ' + relativePath);
    }
    return tenantId + '/' + normalized;
  }

  const ctx = Object.freeze({ tenantId, scopedPath });
  issued.add(ctx);
  return ctx;
}

function isTenantContext(value) {
  return value !== null && typeof value === 'object' && issued.has(value);
}

module.exports = { createTenantContext, TenantScopeError, isTenantContext };
