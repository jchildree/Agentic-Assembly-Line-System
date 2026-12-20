const { EventEmitter } = require('events');
const { createRateLimiter } = require('../security/rate-limit');
const { corsHeaders, securityHeaders, clientIp, readBodyLimited } = require('../security/http-guards');

test('rate limiter allows up to the limit then blocks with retryAfter', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  expect(rl.check('ip').allowed).toBe(true);
  expect(rl.check('ip').allowed).toBe(true);
  const third = rl.check('ip');
  expect(third.allowed).toBe(false);
  expect(third.retryAfterSec).toBe(1);
  expect(rl.check('other').allowed).toBe(true);
  t = 1000;
  expect(rl.check('ip').allowed).toBe(true);
});

test('rate limiter prunes expired entries when the map grows', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 1, windowMs: 10, now: () => t, maxKeys: 3 });
  rl.check('a'); rl.check('b'); rl.check('c');
  t = 100;
  rl.check('d');
  expect(rl.size()).toBe(1);
});

test('cors echoes only allow-listed origins', () => {
  const allowed = ['https://greensidegaming.org', 'null'];
  expect(corsHeaders('https://greensidegaming.org', allowed)['Access-Control-Allow-Origin']).toBe('https://greensidegaming.org');
  expect(corsHeaders('null', allowed)['Access-Control-Allow-Origin']).toBe('null');
  const evil = corsHeaders('https://evil.example', allowed);
  expect(evil['Access-Control-Allow-Origin']).toBeUndefined();
  expect(evil.Vary).toBe('Origin');
  expect(corsHeaders(undefined, allowed)['Access-Control-Allow-Origin']).toBeUndefined();
});

test('security headers: json gets CSP and no-store, prod adds HSTS', () => {
  const dev = securityHeaders({ isProd: false, contentType: 'application/json' });
  expect(dev['X-Content-Type-Options']).toBe('nosniff');
  expect(dev['X-Frame-Options']).toBe('DENY');
  expect(dev['Content-Security-Policy']).toMatch(/default-src 'none'/);
  expect(dev['Cache-Control']).toBe('no-store');
  expect(dev['Strict-Transport-Security']).toBeUndefined();
  const prod = securityHeaders({ isProd: true, contentType: 'application/json' });
  expect(prod['Strict-Transport-Security']).toMatch(/max-age=31536000/);
  const html = securityHeaders({ isProd: true, contentType: 'text/html' });
  expect(html['Content-Security-Policy']).toBeUndefined();
  expect(html['Cache-Control']).toBeUndefined();
});

test('clientIp honours trustProxy modes and ignores spoofable headers otherwise', () => {
  const req = (headers) => ({ headers, socket: { remoteAddress: '10.0.0.9' } });
  expect(clientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), null)).toBe('10.0.0.9');
  expect(clientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), 'cloudflare')).toBe('1.2.3.4');
  expect(clientIp(req({}), 'cloudflare')).toBe('10.0.0.9');
  expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9, 5.6.7.8' }), 'xff')).toBe('5.6.7.8');
  expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9' }), 'cloudflare')).toBe('10.0.0.9');
});

function fakeReq(chunks, headers = {}) {
  const req = new EventEmitter();
  req.headers = headers;
  req.pause = jest.fn();
  req.off = req.removeListener;
  setImmediate(() => {
    for (const c of chunks) req.emit('data', Buffer.from(c));
    req.emit('end');
  });
  return req;
}

test('readBodyLimited returns the body when under the cap', async () => {
  await expect(readBodyLimited(fakeReq(['{"a":', '1}']), 100)).resolves.toBe('{"a":1}');
});

test('readBodyLimited rejects 413 when streamed bytes exceed the cap', async () => {
  await expect(readBodyLimited(fakeReq(['x'.repeat(60), 'x'.repeat(60)]), 100))
    .rejects.toMatchObject({ status: 413, message: 'request body too large' });
});

test('readBodyLimited rejects early on a declared content-length over the cap', async () => {
  await expect(readBodyLimited(fakeReq([], { 'content-length': '5000' }), 100))
    .rejects.toMatchObject({ status: 413 });
});
