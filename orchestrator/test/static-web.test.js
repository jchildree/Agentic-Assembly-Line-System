'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStaticWeb } = require('../static-web');

let base;
let webRoot;
let serve;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-web-'));
  webRoot = path.join(base, 'web');
  fs.mkdirSync(path.join(webRoot, 'css'), { recursive: true });
  fs.writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  fs.writeFileSync(path.join(webRoot, 'app.js'), 'console.log(1);');
  fs.writeFileSync(path.join(webRoot, 'css', 'site.css'), 'body{}');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'SECRET-DO-NOT-SERVE');
  serve = createStaticWeb({ webRoot });
});

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

test('/web and /web/ serve index.html as text/html', () => {
  for (const p of ['/web', '/web/']) {
    const out = serve(p);
    expect(out.status).toBe(200);
    expect(out.contentType).toBe('text/html; charset=utf-8');
    expect(out.body.toString()).toContain('<title>app</title>');
  }
});

test('known asset types get their MIME type', () => {
  expect(serve('/web/app.js').contentType).toBe('application/javascript; charset=utf-8');
  expect(serve('/web/css/site.css').contentType).toBe('text/css; charset=utf-8');
});

test('unknown /web/* paths fall back to index.html (SPA)', () => {
  const out = serve('/web/dashboard/deep/route');
  expect(out.status).toBe(200);
  expect(out.contentType).toBe('text/html; charset=utf-8');
  expect(out.body.toString()).toContain('<title>app</title>');
});

test('a directory path falls back to index.html instead of erroring', () => {
  expect(serve('/web/css').status).toBe(200);
});

test('a literal ../ escape returns 403 and never reads the file outside web', () => {
  const out = serve('/web/../secret.txt');
  expect(out.status).toBe(403);
  expect(out.body.toString()).not.toContain('SECRET');
});

test('a percent-encoded ../ escape returns 403', () => {
  const out = serve('/web/%2e%2e/secret.txt');
  expect(out.status).toBe(403);
});

test('a backslash escape never leaks the file outside web', () => {
  const out = serve('/web/..%5csecret.txt');
  expect(out.body.toString()).not.toContain('SECRET');
});

test('malformed percent-encoding returns 400', () => {
  const out = serve('/web/%E0%A4%A');
  expect(out.status).toBe(400);
});

test('returns 404 when web/index.html is absent', () => {
  const empty = createStaticWeb({ webRoot: path.join(base, 'missing') });
  expect(empty('/web/anything').status).toBe(404);
});
