'use strict';

// ADR-021 / ADR-023 Token-authentication seam.
// Given a signed JWT, verify it via an INJECTED verify function, validate the
// claims, and build a fail-closed tenant context. The verified `tenant_id`
// claim is the structural tenant scope (ADR-021) -- it comes from the verified
// token, never a client-supplied parameter. No crypto lives here: the verify
// function is wired at app composition (jsonwebtoken / jose) and mocked in tests.

const { createTenantContext, TenantScopeError } = require('./tenant-scope');

function createTokenAuthenticator(verifyFn) {
  if (typeof verifyFn !== 'function') {
    throw new Error('verifyFn is required (a function token -> claims)');
  }

  function authenticate(token) {
    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('token is required');
    }

    // Deliberately NOT wrapped in try/catch: a verification failure (bad
    // signature / expired) MUST propagate to the caller. Fail closed -- never
    // authenticate on a failed verify.
    const claims = verifyFn(token);

    if (
      claims === null ||
      typeof claims !== 'object' ||
      typeof claims.tenant_id !== 'string' ||
      claims.tenant_id.length === 0
    ) {
      throw new TenantScopeError('token has no tenant_id claim (fail closed)');
    }

    // Re-validates the slug and throws TenantScopeError on an unsafe value, so a
    // forged / garbage tenant_id is rejected here.
    const tenantContext = createTenantContext(claims.tenant_id);

    const tier =
      typeof claims.sub_tier === 'string' && claims.sub_tier.length > 0
        ? claims.sub_tier
        : null;

    return { tenantContext, tier, claims };
  }

  return { authenticate };
}

module.exports = { createTokenAuthenticator };
