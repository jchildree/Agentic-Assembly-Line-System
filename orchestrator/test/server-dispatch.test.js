'use strict';

const http = require('http');
const { dispatch, createServer } = require('../server');

function deps() {
  const seen = { webhook: null, api: null };
  return {
    seen,
    apiRouter: async (req) => { seen.api = req; return { status: 200, body: { ok: true } }; },
    webhookHandler: async (rawBody, sig) => { seen.webhook = { rawBody, sig }; return { status: 200, body: { action: 'credited' } }; },
  };
}

test('OPTIONS short-circuits to 204 (CORS preflight)', async () => {
  const d = deps();
  const out = await dispatch({ method: 'OPTIONS', path: '/wallet', headers: {}, rawBody: '' }, d);
  expect(out.status).toBe(204);
  expect(d.seen.api).toBeNull();
});

test('the webhook route passes the RAW body and signature, never JSON-parsed', async () => {
  const d = deps();
  const raw = '{"id":"evt_1","type":"payment_intent.succeeded"}';
  const out = await dispatch(
    { method: 'POST', path: '/stripe/webhook', headers: { 'stripe-signature': 't=1,v1=abc' }, rawBody: raw },
    d
  );
  expect(out.body.action).toBe('credited');
  expect(d.seen.webhook.rawBody).toBe(raw);
  expect(d.seen.webhook.sig).toBe('t=1,v1=abc');
  expect(d.seen.api).toBeNull();
});

test('api routes parse JSON and reach the router', async () => {
  const d = deps();
  const out = await dispatch(
    { method: 'POST', path: '/runs', headers: { authorization: 'Bearer x' }, rawBody: '{"capUsd":5}' },
    d
  );
  expect(out.status).toBe(200);
  expect(d.seen.api.path).toBe('/runs');
  expect(d.seen.api.body).toEqual({ capUsd: 5 });
});

test('a malformed JSON body fails closed with 400 before any service call', async () => {
  const d = deps();
  const out = await dispatch(
    { method: 'POST', path: '/runs', headers: {}, rawBody: '{not json' },
    d
  );
  expect(out.status).toBe(400);
  expect(d.seen.api).toBeNull();
});
function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function withServer(d, fn) {
  const server = createServer(d);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fn('http://127.0.0.1:' + server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const PKG_VERSION = require('../../package.json').version;

test('GET /health reports gateway unconfigured when GATEWAY_URL is unset', async () => {
  const d = { ...deps(), env: {} };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ ok: true, version: PKG_VERSION, gateway: 'unconfigured' });
  expect(d.seen.api).toBeNull();
});

test('GET /health probes GATEWAY_URL/health with HEAD and reports up on 2xx', async () => {
  const calls = [];
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async (url, opts) => { calls.push({ url, opts }); return { ok: true }; },
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('up');
  expect(calls[0].url).toBe('http://gw.test/health');
  expect(calls[0].opts.method).toBe('HEAD');
  expect(calls[0].opts.signal.aborted).toBe(false);
});

test('GET /health reports gateway down when the probe rejects', async () => {
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('down');
});

test('GET /health reports gateway down on a non-2xx probe response', async () => {
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async () => ({ ok: false, status: 503 }),
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('down');
});

test('a hung gateway probe is aborted at 3000ms and reports down', async () => {
  jest.useFakeTimers();
  try {
    let probeSignal;
    const d = {
      ...deps(),
      env: { GATEWAY_URL: 'http://gw.test' },
      fetchImpl: (url, opts) => {
        probeSignal = opts.signal;
        return new Promise((_, reject) => {
          opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
        });
      },
    };
    const pending = dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
    jest.advanceTimersByTime(2999);
    expect(probeSignal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    const out = await pending;
    expect(probeSignal.aborted).toBe(true);
    expect(out.body.gateway).toBe('down');
  } finally {
    jest.useRealTimers();
  }
});

test('the probe timer is cleared once the probe resolves', async () => {
  jest.useFakeTimers();
  try {
    const d = {
      ...deps(),
      env: { GATEWAY_URL: 'http://gw.test' },
      fetchImpl: async () => ({ ok: true }),
    };
    await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('GET /web/config.js returns window.AAL_CONFIG built from env', async () => {
  const env = {
    AUTH0_DOMAIN: 'tenant.example.auth0.com',
    AUTH0_CLIENT_ID: 'cid',
    AUTH0_AUDIENCE: 'https://api.example',
    APP_BASE_URL: 'https://greensidegaming.org',
  };
  const out = await dispatch({ method: 'GET', path: '/web/config.js', headers: {}, rawBody: '' }, { ...deps(), env });
  expect(out.contentType).toBe('application/javascript; charset=utf-8');
  expect(out.body).toBe(
    'window.AAL_CONFIG = {"auth0Domain":"tenant.example.auth0.com","auth0ClientId":"cid",' +
    '"auth0Audience":"https://api.example","apiBase":"https://greensidegaming.org"};'
  );
});

test('createServer writes a contentType body raw with its own Content-Type and CORS', async () => {
  const d = { ...deps(), env: { APP_BASE_URL: 'https://greensidegaming.org' } };
  const res = await withServer(d, (base) => get(base + '/web/config.js'));
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/javascript; charset=utf-8');
  expect(res.headers['access-control-allow-origin']).toBe('*');
  expect(res.body.toString()).toContain('"apiBase":"https://greensidegaming.org"');
});

test('createServer writes a Buffer body unmodified with the handler Content-Type', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
  const d = { ...deps(), staticWeb: () => ({ status: 200, body: png, contentType: 'image/png' }) };
  const res = await withServer(d, (base) => get(base + '/web/logo.png'));
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('image/png');
  expect(Buffer.compare(res.body, png)).toBe(0);
});
