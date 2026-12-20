'use strict';

const { createPublicKey, createHash } = require('crypto');
const jwt = require('jsonwebtoken');
const { createTokenAuthenticator } = require('./auth');

const REFRESH_MIN_INTERVAL_MS = 60 * 1000;

// The bare slug collides ("a|1" vs "a-1" share a directory), so append a hash of
// the exact sub. Readable prefix, unique suffix.
function slugTenant(sub) {
  const slug = sub.replace(/[^a-z0-9_-]/gi, '-').replace(/^-+/, '').toLowerCase().slice(0, 40);
  const hash = createHash('sha256').update(sub).digest('hex').slice(0, 10);
  return 'u-' + slug + '-' + hash;
}

// audience is the Auth0 API identifier (AUTH0_AUDIENCE), not the client id.
// clientId is accepted as a deprecated alias so older callers keep working.
function createJwksVerifier({ domain, audience, clientId, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  if (!domain) throw new Error('domain is required');
  const expectedAudience = audience || clientId;
  if (!expectedAudience) throw new Error('audience is required');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl is required');

  const issuer = `https://${domain}/`;
  const jwksUrl = issuer + '.well-known/jwks.json';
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
    if (typeof decoded.header.kid !== 'string') throw new Error('malformed JWT');
    const key = await keyFor(decoded.header.kid);
    const claims = jwt.verify(token, key, {
      algorithms: ['RS256'],
      audience: expectedAudience,
      issuer,
      clockTolerance: 5,
    });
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

module.exports = { createJwksVerifier, createAuth0Authenticator, slugTenant };
