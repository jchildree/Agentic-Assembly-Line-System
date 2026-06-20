const jwt = require('jsonwebtoken');
const { createJwtVerifier, createJwtAuthenticator } = require('../jwt-verify');

const SECRET = 'test-secret-do-not-use-in-prod';
const ALGS = ['HS256'];

function sign(payload, opts = {}) {
  return jwt.sign(payload, SECRET, { algorithm: 'HS256', ...opts });
}

describe('createJwtVerifier config validation', () => {
  test('requires a key', () => {
    expect(() => createJwtVerifier({ algorithms: ALGS })).toThrow(/secretOrPublicKey/);
  });
  test('requires a non-empty algorithms allow-list', () => {
    expect(() => createJwtVerifier({ secretOrPublicKey: SECRET })).toThrow(/algorithms/);
    expect(() => createJwtVerifier({ secretOrPublicKey: SECRET, algorithms: [] })).toThrow(/algorithms/);
  });
  test("rejects the 'none' algorithm", () => {
    expect(() => createJwtVerifier({ secretOrPublicKey: SECRET, algorithms: ['none'] })).toThrow(/none/);
  });
});

describe('createJwtAuthenticator (real verify wired into the seam)', () => {
  const auth = createJwtAuthenticator({ secretOrPublicKey: SECRET, algorithms: ALGS });

  test('a validly-signed token resolves to a tenant context + tier + claims', () => {
    const token = sign({ tenant_id: 'tenant-a', sub_tier: 'pro' }, { expiresIn: '5m' });
    const { tenantContext, tier, claims } = auth.authenticate(token);
    expect(tenantContext.tenantId).toBe('tenant-a');
    expect(tier).toBe('pro');
    expect(claims.tenant_id).toBe('tenant-a');
  });

  test('a tampered token fails closed (throws)', () => {
    const token = sign({ tenant_id: 'tenant-a' });
    const tampered = token.slice(0, -3) + 'xyz';
    expect(() => auth.authenticate(tampered)).toThrow();
  });

  test('an expired token fails closed', () => {
    const token = sign({ tenant_id: 'tenant-a' }, { expiresIn: -10 });
    expect(() => auth.authenticate(token)).toThrow(/expired/i);
  });

  test('a token signed with a different secret fails closed', () => {
    const token = jwt.sign({ tenant_id: 'tenant-a' }, 'other-secret', { algorithm: 'HS256' });
    expect(() => auth.authenticate(token)).toThrow();
  });

  test('a token with no tenant_id claim is rejected by the seam', () => {
    const token = sign({ sub_tier: 'pro' });
    expect(() => auth.authenticate(token)).toThrow(/tenant_id/);
  });

  test('a token whose alg is outside the allow-list is rejected (no alg-confusion)', () => {
    // Signed HS256, but the verifier only accepts RS256 -> rejected.
    const rs256Only = createJwtAuthenticator({ secretOrPublicKey: SECRET, algorithms: ['RS256'] });
    const token = sign({ tenant_id: 'tenant-a' });
    expect(() => rs256Only.authenticate(token)).toThrow(/invalid algorithm/i);
  });
});
