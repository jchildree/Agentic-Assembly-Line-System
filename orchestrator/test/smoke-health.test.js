'use strict';

const http = require('http');
const { check } = require('../../scripts/smoke-health');

function serve(status, body) {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    s.listen(0, '127.0.0.1', () => resolve({ s, url: 'http://127.0.0.1:' + s.address().port }));
  });
}

test('passes on a healthy contract', async () => {
  const { s, url } = await serve(200, { ok: true, version: '0.1.0', gateway: 'unconfigured', db: 'up' });
  const r = await check(url, { requireDb: true, retries: 1 });
  s.close();
  expect(r.ok).toBe(true);
});

test('db skipped passes unless requireDb is set', async () => {
  const { s, url } = await serve(200, { ok: true, version: '0.1.0', gateway: 'up', db: 'skipped' });
  const loose = await check(url, { retries: 1 });
  const strict = await check(url, { requireDb: true, retries: 1 });
  s.close();
  expect(loose.ok).toBe(true);
  expect(strict.ok).toBe(false);
  expect(strict.reason).toMatch(/db/);
});

test('fails when db is down', async () => {
  const { s, url } = await serve(200, { ok: true, version: '0.1.0', gateway: 'up', db: 'down' });
  const r = await check(url, { retries: 1 });
  s.close();
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/db/);
});

test('fails on non-200', async () => {
  const { s, url } = await serve(503, { ok: false });
  const r = await check(url, { retries: 1 });
  s.close();
  expect(r.ok).toBe(false);
});

test('fails when the server is unreachable', async () => {
  const r = await check('http://127.0.0.1:1', { retries: 1, delayMs: 10 });
  expect(r.ok).toBe(false);
});
