const os = require('os');
const jwt = require('jsonwebtoken');
const { createServer, buildDeps } = require('../server');
const { resolveSecurityConfig } = require('../security/config');

function stubDeps(over = {}) {
  return {
    apiRouter: over.apiRouter || (async () => ({ status: 200, body: { ok: true } })),
    webhookHandler: over.webhookHandler || (async () => ({ status: 200, body: { received: true } })),
  };
}

function sec(over = {}) {
  return { ...resolveSecurityConfig({}), ...over };
}

async function boot(deps, security) {
  const server = createServer(deps, security);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, close: () => { server.closeAllConnections(); return new Promise(r => server.close(r)); } };
}

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errSpy.mockRestore());

test('responses carry security headers and echo only an allow-listed origin', async () => {
  const s = await boot(stubDeps(), sec({ isProd: true }));
  const res = await fetch(s.base + '/wallet', { headers: { Origin: 'https://greensidegaming.org' } });
  expect(res.headers.get('access-control-allow-origin')).toBe('https://greensidegaming.org');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
  expect(res.headers.get('strict-transport-security')).toMatch(/max-age/);
  expect(res.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
  await s.close();
});

test('a disallowed origin gets no CORS grant', async () => {
  const s = await boot(stubDeps(), sec());
  const res = await fetch(s.base + '/wallet', { headers: { Origin: 'https://evil.example' } });
  expect(res.headers.get('access-control-allow-origin')).toBeNull();
  const pre = await fetch(s.base + '/wallet', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  expect(pre.status).toBe(204);
  expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  await s.close();
});

test('an oversized body gets 413 before dispatch', async () => {
  const apiRouter = jest.fn(async () => ({ status: 200, body: {} }));
  const s = await boot(stubDeps({ apiRouter }), sec({ maxBodyBytes: 100 }));
  const res = await fetch(s.base + '/runs', { method: 'POST', body: JSON.stringify({ p: 'x'.repeat(300) }) });
  expect(res.status).toBe(413);
  expect(apiRouter).not.toHaveBeenCalled();
  await s.close();
});

test('auth routes are rate limited per client with Retry-After', async () => {
  const s = await boot(stubDeps(), sec({ rateLimits: { '/auth/callback': { limit: 2, windowMs: 60000 } } }));
  const hit = () => fetch(s.base + '/auth/callback', { method: 'POST', body: '{"code":"c","codeVerifier":"v"}' });
  expect((await hit()).status).toBe(503);
  expect((await hit()).status).toBe(503);
  const third = await hit();
  expect(third.status).toBe(429);
  expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await third.json()).toEqual({ error: 'too many requests' });
  await s.close();
});

test('behind cloudflare, clients are limited by CF-Connecting-IP, not the socket', async () => {
  const s = await boot(stubDeps(), sec({ trustProxy: 'cloudflare', globalRatePerMin: 1 }));
  const get = (ip) => fetch(s.base + '/wallet', { headers: { 'CF-Connecting-IP': ip } });
  expect((await get('1.1.1.1')).status).toBe(200);
  expect((await get('1.1.1.1')).status).toBe(429);
  expect((await get('2.2.2.2')).status).toBe(200);
  await s.close();
});

test('without trustProxy, a spoofed CF-Connecting-IP does not evade the limit', async () => {
  const s = await boot(stubDeps(), sec({ trustProxy: null, globalRatePerMin: 1 }));
  const get = (ip) => fetch(s.base + '/wallet', { headers: { 'CF-Connecting-IP': ip, 'X-Forwarded-For': ip } });
  expect((await get('1.1.1.1')).status).toBe(200);
  expect((await get('2.2.2.2')).status).toBe(429);
  await s.close();
});

test('the global limiter applies to other routes but not the Stripe webhook', async () => {
  const s = await boot(stubDeps(), sec({ globalRatePerMin: 2 }));
  const wallet = () => fetch(s.base + '/wallet');
  expect((await wallet()).status).toBe(200);
  expect((await wallet()).status).toBe(200);
  expect((await wallet()).status).toBe(429);
  for (let i = 0; i < 5; i++) {
    expect((await fetch(s.base + '/stripe/webhook', { method: 'POST', body: '{}' })).status).toBe(200);
  }
  await s.close();
});

test('an unhandled dispatch error returns a generic 500', async () => {
  const apiRouter = async () => { throw new Error('postgres://user:pw@host/db exploded'); };
  const s = await boot(stubDeps({ apiRouter }), sec());
  const res = await fetch(s.base + '/wallet');
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'internal' });
  await s.close();
});

test('a dispatch result may supply its own headers and a raw body', async () => {
  const apiRouter = async () => ({ status: 200, body: '<html></html>', headers: { 'Content-Type': 'text/html' } });
  const s = await boot(stubDeps({ apiRouter }), sec());
  const res = await fetch(s.base + '/page');
  expect(res.headers.get('content-type')).toMatch(/^text\/html/);
  expect(res.headers.get('content-security-policy')).toBeNull();
  expect(await res.text()).toBe('<html></html>');
  await s.close();
});

test('buildDeps fails closed in production without a JWT secret', async () => {
  await expect(buildDeps({ NODE_ENV: 'production' })).rejects.toThrow(/JWT_SECRET/);
});

test('buildDeps in production with a strong secret authenticates only valid tokens', async () => {
  const secret = 'p'.repeat(40);
  const deps = await buildDeps({
    NODE_ENV: 'production', JWT_SECRET: secret, AAL_RUNS_DIR: os.tmpdir(), AAL_ADAPTERS: 'stub',
  });
  const good = jwt.sign({ tenant_id: 'tenant-a' }, secret, { algorithm: 'HS256' });
  const bad = jwt.sign({ tenant_id: 'tenant-a' }, 'dev-insecure-secret', { algorithm: 'HS256' });
  const ok = await deps.apiRouter({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + good }, body: {} });
  expect(ok.status).toBe(200);
  const no = await deps.apiRouter({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + bad }, body: {} });
  expect(no.status).toBe(401);
  expect(deps.security.isProd).toBe(true);
});
