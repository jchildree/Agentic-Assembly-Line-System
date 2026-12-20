const { resolveSecurityConfig } = require('../security/config');

const SECRET32 = 's'.repeat(32);

test('dev (no NODE_ENV) falls back to a dev secret and localhost origins', () => {
  const c = resolveSecurityConfig({});
  expect(c.isProd).toBe(false);
  expect(c.jwt.mode).toBe('hs256');
  expect(c.jwt.secret).toBe('dev-insecure-secret');
  expect(c.allowedOrigins).toContain('http://localhost:5173');
});

test('production without JWT_SECRET or Auth0 throws', () => {
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
});

test('production rejects a short or default HS secret', () => {
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: 'dev-insecure-secret' })).toThrow(/at least 32/);
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/at least 32/);
});

test('production accepts a 32+ char secret and defaults to the greensidegaming.org allow-list', () => {
  const c = resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: SECRET32 });
  expect(c.jwt).toMatchObject({ mode: 'hs256', alg: 'HS256' });
  expect(c.allowedOrigins).toEqual([
    'https://greensidegaming.org',
    'https://www.greensidegaming.org',
    'https://api.greensidegaming.org',
    'null',
  ]);
});

test('AUTH0_DOMAIN requires AUTH0_AUDIENCE in every environment', () => {
  expect(() => resolveSecurityConfig({ AUTH0_DOMAIN: 'x.auth0.com' })).toThrow(/AUTH0_AUDIENCE/);
  const c = resolveSecurityConfig({ NODE_ENV: 'production', AUTH0_DOMAIN: 'x.auth0.com', AUTH0_AUDIENCE: 'https://api.greensidegaming.org' });
  expect(c.jwt).toEqual({ mode: 'auth0', domain: 'x.auth0.com', audience: 'https://api.greensidegaming.org' });
});

test('AAL_CORS_ORIGINS overrides the list and may not contain *', () => {
  const c = resolveSecurityConfig({ AAL_CORS_ORIGINS: 'https://a.example, app://greenside' });
  expect(c.allowedOrigins).toEqual(['https://a.example', 'app://greenside']);
  expect(() => resolveSecurityConfig({ AAL_CORS_ORIGINS: '*' })).toThrow(/wildcard/);
});

test('limits have sane defaults and env overrides', () => {
  const d = resolveSecurityConfig({});
  expect(d.maxBodyBytes).toBe(1048576);
  expect(d.maxTopUpUsd).toBe(500);
  expect(d.rateLimits['/auth/callback']).toEqual({ limit: 10, windowMs: 60000 });
  expect(d.rateLimits['/auth/refresh']).toEqual({ limit: 30, windowMs: 60000 });
  expect(d.rateLimits['/wallet/topup']).toEqual({ limit: 10, windowMs: 60000 });
  expect(d.globalRatePerMin).toBe(300);
  const o = resolveSecurityConfig({ AAL_MAX_BODY_BYTES: '2048', AAL_MAX_TOPUP_USD: '100', AAL_GLOBAL_RATE_PER_MIN: '5', AAL_TRUST_PROXY: 'cloudflare' });
  expect(o).toMatchObject({ maxBodyBytes: 2048, maxTopUpUsd: 100, globalRatePerMin: 5, trustProxy: 'cloudflare' });
});

test('invalid AAL_TRUST_PROXY throws', () => {
  expect(() => resolveSecurityConfig({ AAL_TRUST_PROXY: 'maybe' })).toThrow(/AAL_TRUST_PROXY/);
});
