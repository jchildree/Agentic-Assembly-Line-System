'use strict';

// ADR-021 / ADR-023 -- real JWT verification wired into the auth seam.
// createTokenAuthenticator (auth.js) stays crypto-free and takes an injected
// verify fn; this module is that injection at app composition. The seam itself
// is unchanged, so it remains unit-testable with a mock verify fn.
//
// SECURITY: the accepted algorithms are EXPLICIT and ENFORCED. We never let the
// token's own header pick the algorithm -- that is the classic alg-confusion /
// "alg: none" attack. jwt.verify throws on a bad signature, expiry, or an
// algorithm outside the allow-list, and that throw propagates to the
// authenticator, which fails closed.

const jwt = require('jsonwebtoken');
const { createTokenAuthenticator } = require('./auth');

function createJwtVerifier({ secretOrPublicKey, algorithms } = {}) {
  if (!secretOrPublicKey) {
    throw new Error('secretOrPublicKey is required (HS* shared secret or RS*/ES* public key)');
  }
  if (!Array.isArray(algorithms) || algorithms.length === 0) {
    throw new Error('algorithms must be a non-empty allow-list (e.g. ["HS256"] or ["RS256"]) -- never inferred from the token');
  }
  if (algorithms.includes('none')) {
    throw new Error("algorithm 'none' is not permitted");
  }

  return function verify(token) {
    return jwt.verify(token, secretOrPublicKey, { algorithms });
  };
}

// Convenience for app composition: build a fully-real authenticator in one call.
function createJwtAuthenticator(config) {
  return createTokenAuthenticator(createJwtVerifier(config));
}

module.exports = { createJwtVerifier, createJwtAuthenticator };
