'use strict';

const http = require('http');
const { dispatch, createServer } = require('../server');

const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const { createApiRouter } = require('../api-router');
const { createServices } = require('../services');
const { createJwtAuthenticator } = require('../jwt-verify');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet } = require('../wallet');
const { createFileBackend } = require('../storage/file-backend');
const { writeSnapshot } = require('../snapshot');

const WIRE_SECRET = 'wire-test-secret-0123456789abcdef';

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
function get(url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers }, (res) => {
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
  expect(out.body).toEqual({ ok: true, version: PKG_VERSION, gateway: 'unconfigured', db: 'skipped' });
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

test('createServer writes a contentType body raw with its own Content-Type and allow-listed CORS', async () => {
  const d = { ...deps(), env: { APP_BASE_URL: 'https://greensidegaming.org' } };
  const res = await withServer(d, (base) => get(base + '/web/config.js', { Origin: 'https://greensidegaming.org' }));
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/javascript; charset=utf-8');
  expect(res.headers['access-control-allow-origin']).toBe('https://greensidegaming.org');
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

const CONFIGURED_ENV = {
  AUTH0_DOMAIN: 'tenant.example.com',
  AUTH0_CLIENT_ID: 'cid',
  AUTH0_CLIENT_SECRET: 'csec',
};

function authDeps(overrides = {}) {
  const calls = { exchange: [], refresh: [] };
  const auth = {
    isAuth0Configured: (env) => Boolean(env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET),
    exchangeCode: async (code, verifier) => {
      calls.exchange.push([code, verifier]);
      return { accessToken: 'at', refreshToken: 'rt', expiresAt: 1 };
    },
    refreshAccessToken: async (rt) => {
      calls.refresh.push(rt);
      return { accessToken: 'at2', refreshToken: rt, expiresAt: 2 };
    },
  };
  return { ...deps(), auth, env: CONFIGURED_ENV, calls, ...overrides };
}

const callbackReq = (rawBody) => ({ method: 'POST', path: '/auth/callback', headers: {}, rawBody });
const refreshReq = (rawBody) => ({ method: 'POST', path: '/auth/refresh', headers: {}, rawBody });

test('POST /auth/callback returns tokens and never reaches the authenticated api router', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ accessToken: 'at', refreshToken: 'rt', expiresAt: 1 });
  expect(d.calls.exchange).toEqual([['abc', 'v1']]);
  expect(d.seen.api).toBeNull();
});

test('POST /auth/callback without codeVerifier is 400 with a generic body', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('{"code":"abc"}'), d);
  expect(out.status).toBe(400);
  expect(out.body).toEqual({ error: 'code and codeVerifier are required' });
  expect(d.calls.exchange).toEqual([]);
});

test('POST /auth/callback with an empty body is 400', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq(''), d);
  expect(out.status).toBe(400);
});

test('POST /auth/callback with JSON null is 400, not 500', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('null'), d);
  expect(out.status).toBe(400);
});

test('POST /auth/callback is 503 when Auth0 env is missing', async () => {
  const d = authDeps({ env: {} });
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(503);
  expect(out.body).toEqual({ error: 'auth not configured' });
  expect(d.calls.exchange).toEqual([]);
});

test('POST /auth/callback maps upstream failure to a generic 502 that does not echo the cause', async () => {
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const d = authDeps();
  d.auth.exchangeCode = async () => {
    throw new Error('invalid_grant: secret-detail');
  };
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(502);
  expect(out.body).toEqual({ error: 'Auth0 exchange failed' });
  expect(JSON.stringify(out.body)).not.toContain('secret-detail');
  errSpy.mockRestore();
});

test('POST /auth/refresh returns refreshed tokens', async () => {
  const d = authDeps();
  const out = await dispatch(refreshReq('{"refreshToken":"old-rt"}'), d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ accessToken: 'at2', refreshToken: 'old-rt', expiresAt: 2 });
  expect(d.calls.refresh).toEqual(['old-rt']);
  expect(d.seen.api).toBeNull();
});

test('POST /auth/refresh without refreshToken is 400', async () => {
  const d = authDeps();
  const out = await dispatch(refreshReq('{}'), d);
  expect(out.status).toBe(400);
  expect(out.body).toEqual({ error: 'refreshToken is required' });
  expect(d.calls.refresh).toEqual([]);
});

test('POST /auth/refresh is 503 when Auth0 env is missing', async () => {
  const d = authDeps({ env: {} });
  const out = await dispatch(refreshReq('{"refreshToken":"r"}'), d);
  expect(out.status).toBe(503);
});

test('POST /auth/refresh maps upstream failure to a generic 502', async () => {
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const d = authDeps();
  d.auth.refreshAccessToken = async () => {
    throw new Error('upstream detail');
  };
  const out = await dispatch(refreshReq('{"refreshToken":"r"}'), d);
  expect(out.status).toBe(502);
  expect(out.body).toEqual({ error: 'Auth0 exchange failed' });
  errSpy.mockRestore();
});

test('the legacy /webhooks/stripe path is NOT routed to the Stripe handler', async () => {
  const d = deps();
  await dispatch(
    { method: 'POST', path: '/webhooks/stripe', headers: { 'stripe-signature': 't=1,v1=abc' }, rawBody: '{}' },
    d
  );
  expect(d.seen.webhook).toBeNull();
  expect(d.seen.api).not.toBeNull();
});

function wireToken(tenantId) {
  return jwt.sign({ tenant_id: tenantId }, WIRE_SECRET, { algorithm: 'HS256' });
}

function wire({ credit = 100, runExecutor, runResumer, config = {} } = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-wire-'));
  if (credit > 0) {
    creditWallet(runsDir, createTenantContext('tenant-a'), { amountUsd: credit, idemKey: 'seed-' + credit });
  }
  const store = createFileBackend({ runsDir, tenantStorePath: path.join(runsDir, 'tenant-store.json') });
  const services = createServices({
    runsDir,
    store,
    config: { defaultCapUsd: 5, maxRunCapUsd: 50, ...config },
    runExecutor: runExecutor || jest.fn(async () => {}),
    runResumer: runResumer || jest.fn(async () => {}),
    idGen: () => 'run-1',
  });
  const apiRouter = createApiRouter({
    authenticate: createJwtAuthenticator({ secretOrPublicKey: WIRE_SECRET, algorithms: ['HS256'] }).authenticate,
    services,
  });
  const req = (method, p, tenantId, body = {}) => apiRouter({
    method,
    path: p,
    headers: { authorization: 'Bearer ' + wireToken(tenantId) },
    body,
  });
  return { runsDir, services, apiRouter, req };
}

const flush = () => new Promise(r => setImmediate(r));

let wireDirs = [];
afterEach(() => {
  for (const d of wireDirs) fs.rmSync(d, { recursive: true, force: true });
  wireDirs = [];
});
function track(w) { wireDirs.push(w.runsDir); return w; }

describe('POST /runs wiring: cap, wallet hold, executor handoff', () => {
  test('a run starts with tenantContext, the default cap and the logsDir', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { prompt: 'build X' });
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ runId: 'run-1', capUsd: 5, state: 'INPUT_RUNNING' });
    await flush();
    expect(runExecutor).toHaveBeenCalledTimes(1);
    const args = runExecutor.mock.calls[0][0];
    expect(args.tenantContext.tenantId).toBe('tenant-a');
    expect(args.capUsd).toBe(5);
    expect(args.runsDir).toBe(w.runsDir);
    expect(args.logsDir).toBe('logs');
    expect(args.prompt).toBe('build X');
  });

  test('cap refusal: zero, non-numeric and above-max caps return 400 and never start a run', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ runExecutor }));
    for (const capUsd of [0, -1, 'abc', 51]) {
      const out = await w.req('POST', '/runs', 'tenant-a', { capUsd });
      expect(out.status).toBe(400);
      expect(out.body.error).toMatch(/capUsd must be a number > 0 and <= 50/);
    }
    await flush();
    expect(runExecutor).not.toHaveBeenCalled();
  });

  test('insufficient wallet: a balance below the cap returns 402 and never starts a run', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 4, runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { capUsd: 5 });
    expect(out.status).toBe(402);
    expect(out.body.error).toMatch(/insufficient wallet balance/);
    await flush();
    expect(runExecutor).not.toHaveBeenCalled();
  });

  test('a balance exactly equal to the cap passes the hold check', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 5, runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { capUsd: 5 });
    expect(out.status).toBe(200);
  });

  test('requireBalance false skips the hold check (used only by unit tests)', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 0, runExecutor, config: { requireBalance: false } }));
    const out = await w.req('POST', '/runs', 'tenant-a', {});
    expect(out.status).toBe(200);
  });
});

describe('POST /runs/:id/resume wiring: tenant scope, state, runId shape', () => {
  function seedPaused(w, tenantId, runId, state) {
    writeSnapshot(path.join(w.runsDir, tenantId), runId, {
      state, envelopePath: null, totalCostUsd: 0.5, reason: 'cap_would_exceed',
    });
  }

  test('the owning tenant resumes a paused run: 200 and runResumer gets the tenantContext', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-paused', 'BUILD_RUNNING');
    const out = await w.req('POST', '/runs/run-paused/resume', 'tenant-a', {});
    expect(out).toEqual({ status: 200, body: { runId: 'run-paused', resuming: true } });
    await flush();
    expect(runResumer).toHaveBeenCalledTimes(1);
    expect(runResumer.mock.calls[0][0].tenantContext.tenantId).toBe('tenant-a');
    expect(runResumer.mock.calls[0][0].runId).toBe('run-paused');
  });

  test('tenant B cannot resume tenant A run: 404 and the snapshot is not touched', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const snapPath = path.join(w.runsDir, 'tenant-a', 'run-a', 'snapshot.json');
    const before = fs.readFileSync(snapPath, 'utf8');
    const out = await w.req('POST', '/runs/run-a/resume', 'tenant-b', {});
    expect(out.status).toBe(404);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
    expect(fs.readFileSync(snapPath, 'utf8')).toBe(before);
  });

  test('a terminal snapshot (PHASE_COMPLETE or ABORTED) returns 409 and never resumes', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-done', 'PHASE_COMPLETE');
    seedPaused(w, 'tenant-a', 'run-dead', 'ABORTED');
    for (const id of ['run-done', 'run-dead']) {
      const out = await w.req('POST', '/runs/' + id + '/resume', 'tenant-a', {});
      expect(out.status).toBe(409);
      expect(out.body.error).toMatch(/terminal/);
    }
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('a run with only a cost-report (clean OWNER_UAT finish, no snapshot) returns 409', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    const dir = path.join(w.runsDir, 'tenant-a', 'run-clean');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT', total_usd: 0.03 }));
    const out = await w.req('POST', '/runs/run-clean/resume', 'tenant-a', {});
    expect(out.status).toBe(409);
    expect(out.body.error).toMatch(/not resumable/);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('a traversal runId returns 404 before any filesystem read', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const out = await w.req('POST', '/runs/..%2F..%2Ftenant-a%2Frun-a/resume', 'tenant-b', {});
    expect(out.status).toBe(404);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('GET /runs/:id for another tenant reports found false, not the other tenant state', async () => {
    const w = track(wire());
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const out = await w.req('GET', '/runs/run-a', 'tenant-b', {});
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ runId: 'run-a', state: null, found: false });
  });
});

test('GET /topup/success and /topup/cancel alias to the static pages', async () => {
  const staticWeb = jest.fn((p) => ({ status: 200, body: p, contentType: 'text/html; charset=utf-8' }));
  const dd = { apiRouter: jest.fn(), webhookHandler: jest.fn(), staticWeb, env: {} };
  const ok = await dispatch({ method: 'GET', path: '/topup/success', headers: {}, rawBody: '' }, dd);
  const cx = await dispatch({ method: 'GET', path: '/topup/cancel', headers: {}, rawBody: '' }, dd);
  expect(ok.body).toBe('/web/topup-success.html');
  expect(cx.body).toBe('/web/topup-cancel.html');
  expect(dd.apiRouter).not.toHaveBeenCalled();
});
