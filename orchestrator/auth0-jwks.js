'use strict';

const { createPublicKey } = require('crypto');
const jwt = require('jsonwebtoken');
const { createTokenAuthenticator } = require('./auth');

const REFRESH_MIN_INTERVAL_MS = 60 * 1000;

function slugTenant(sub) {
  return sub.replace(/[^a-z0-9_-]/gi, '-').replace(/^-+/, '').toLowerCase();
}

function createJwksVerifier({ domain, clientId, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  if (!domain) throw new Error('domain is required');
  if (!clientId) throw new Error('clientId is required');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl is required');

  const jwksUrl = `https://${domain}/.well-known/jwks.json`;
  let keys = new Map();
  let lastAttemptAt = -Infinity;
  let inflight = null;

  async function fetchKeys() {
    lastAttemptAt = now();
    const res = await fetchImpl(jwksUrl);
    if (!res.ok) throw new Error('JWKS fetch failed: ' + res.status);
    const body = await res.json();
    const next = new Map();
    for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
      if (!jwk.kid || jwk.kty !== 'RSA') continue;
      if (jwk.use && jwk.use !== 'sig') continue;
      next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    }
    keys = next;
    return next.size;
  }

  function refresh() {
    if (!inflight) {
      inflight = fetchKeys().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  async function keyFor(kid) {
    if (keys.has(kid)) return keys.get(kid);
    if (inflight) {
      await inflight;
    } else if (now() - lastAttemptAt >= REFRESH_MIN_INTERVAL_MS) {
      await refresh();
    }
    if (keys.has(kid)) return keys.get(kid);
    throw new Error('unknown kid: ' + kid);
  }

  async function verify(token) {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || !decoded.header) throw new Error('malformed JWT');
    const key = await keyFor(decoded.header.kid);
    const claims = jwt.verify(token, key, { algorithms: ['RS256'], audience: clientId });
    if (!claims.tenant_id && typeof claims.sub === 'string') {
      claims.tenant_id = slugTenant(claims.sub);
    }
    return claims;
  }

  return { load: refresh, verify };
}

function createAuth0Authenticator(verifier) {
  if (!verifier || typeof verifier.verify !== 'function') {
    throw new Error('verifier with verify() is required');
  }
  return {
    async authenticate(token) {
      const claims = await verifier.verify(token);
      return createTokenAuthenticator(() => claims).authenticate(token);
    },
  };
}

module.exports = { createJwksVerifier, createAuth0Authenticator };
