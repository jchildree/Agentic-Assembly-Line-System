// orchestrator/test/web-serving.test.js
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createServer, buildDeps } = require('../server');

function get(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: data }));
    }).on('error', reject);
  });
}

describe('canonical server serves the web client', () => {
  let server;
  let port;
  let tmp;
  let saved = {};
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-websrv-'));
    const env = {
      AAL_RUNS_DIR: path.join(tmp, 'runs'),
      AAL_LOGS_DIR: path.join(tmp, 'logs'),
      AAL_TENANT_STORE: path.join(tmp, 'tenant-store.json'),
      JWT_SECRET: 'web-serving-test-secret-0123456789abcdef',
      JWT_ALG: 'HS256',
      AUTH0_DOMAIN: 'tenant.auth0.com',
      AUTH0_CLIENT_ID: 'cid',
      AUTH0_AUDIENCE: 'https://api.aal',
      APP_BASE_URL: 'http://localhost',
    };
    saved = {};
    ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_AUDIENCE'].forEach((k) => { saved[k] = process.env[k]; process.env[k] = env[k]; });
    server = createServer(await buildDeps(env, { adapters: {}, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ keys: [] }) }) }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  });
  afterAll(async () => {
    Object.keys(saved).forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('GET /web/config.js exposes runtime config', async () => {
    const r = await get(port, '/web/config.js');
    expect(r.status).toBe(200);
    expect(r.type).toMatch(/javascript/);
    expect(r.body).toContain('window.AAL_CONFIG');
    expect(r.body).toContain('tenant.auth0.com');
  });

  test.each([
    ['/web/dashboard.html', /Run History/],
    ['/web/lib/auth.js', /createAuth/],
    ['/web/run.html', /runFields/],
    ['/topup/success', /Payment received/],
    ['/topup/cancel', /Checkout canceled/],
  ])('GET %s', async (p, re) => {
    const r = await get(port, p);
    expect(r.status).toBe(200);
    expect(r.body).toMatch(re);
  });

  test('path traversal is refused', async () => {
    const r = await get(port, '/web/../package.json');
    expect([400, 401, 403, 404]).toContain(r.status);
    expect(r.body).not.toContain('"scripts"');
  });
});
