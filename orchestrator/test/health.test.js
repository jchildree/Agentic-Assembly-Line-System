'use strict';

const { probeDb, buildHealthResult } = require('../health');
const { dispatch } = require('../server');

const never = async () => { throw new Error('must not be reached'); };
const pg = (ping) => ({ kind: 'postgres', ping });

describe('probeDb', () => {
  test('file backend and missing store are skipped and never ping', async () => {
    const ping = jest.fn(async () => {});
    expect(await probeDb({ kind: 'file', ping })).toBe('skipped');
    expect(await probeDb(undefined)).toBe('skipped');
    expect(ping).not.toHaveBeenCalled();
  });

  test('postgres with a resolving ping is up', async () => {
    expect(await probeDb(pg(async () => {}))).toBe('up');
  });

  test('rejecting and synchronously throwing pings are down', async () => {
    expect(await probeDb(pg(async () => { throw new Error('ECONNREFUSED 10.0.0.5'); }))).toBe('down');
    expect(await probeDb(pg(() => { throw new Error('boom'); }))).toBe('down');
  });

  test('a hung ping is cut off at timeoutMs', async () => {
    const started = Date.now();
    expect(await probeDb(pg(() => new Promise(() => {})), 25)).toBe('down');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  test('postgres without a ping function is down, not a crash', async () => {
    expect(await probeDb({ kind: 'postgres' })).toBe('down');
  });
});

describe('buildHealthResult', () => {
  test('db up or skipped is 200 ok', () => {
    expect(buildHealthResult({ version: '1', gateway: 'unconfigured', db: 'up' }))
      .toEqual({ status: 200, body: { ok: true, version: '1', gateway: 'unconfigured', db: 'up' } });
    expect(buildHealthResult({ version: '1', gateway: 'down', db: 'skipped' }).status).toBe(200);
  });

  test('db down is a 503 with exactly the generic keys', () => {
    const out = buildHealthResult({ version: '1', gateway: 'unconfigured', db: 'down' });
    expect(out.status).toBe(503);
    expect(Object.keys(out.body).sort()).toEqual(['db', 'gateway', 'ok', 'version']);
    expect(out.body.ok).toBe(false);
  });
});

describe('GET /health through dispatch', () => {
  const req = { method: 'GET', path: '/health', headers: {}, rawBody: '' };
  const base = { apiRouter: never, webhookHandler: never, env: {} };

  test('postgres up returns 200 db up', async () => {
    const out = await dispatch(req, { ...base, store: pg(async () => {}) });
    expect(out.status).toBe(200);
    expect(out.body.db).toBe('up');
  });

  test('postgres down returns generic 503 with no internals', async () => {
    const store = pg(async () => { throw new Error('postgresql://user:secret@host/db'); });
    const out = await dispatch(req, { ...base, store });
    expect(out.status).toBe(503);
    expect(out.body.db).toBe('down');
    expect(out.body.ok).toBe(false);
    expect(JSON.stringify(out.body)).not.toMatch(/secret|postgresql/);
  });

  test('file backend reports skipped with 200', async () => {
    const out = await dispatch(req, { ...base, store: { kind: 'file' } });
    expect(out.status).toBe(200);
    expect(out.body.db).toBe('skipped');
  });
});
