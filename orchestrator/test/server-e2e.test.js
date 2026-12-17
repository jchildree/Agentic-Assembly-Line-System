'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { buildDeps, createServer } = require('../server');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, balanceOf } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');

const SECRET = 'e2e-test-secret-0123456789abcdef';
const TERMINAL_OK = ['OWNER_UAT', 'PHASE_COMPLETE', 'ABORTED'];

let tmp, runsDir, logsDir, server, base;
let runIdA;

function stubs() {
  return {
    'input-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'build-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'qa-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
}

function token(tenantId) {
  return jwt.sign({ tenant_id: tenantId }, SECRET, { algorithm: 'HS256' });
}

async function call(method, p, tenantId, body) {
  const headers = { 'content-type': 'application/json' };
  if (tenantId) headers.authorization = 'Bearer ' + token(tenantId);
  const res = await fetch(base + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function pollTerminal(tenantId, runId) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const r = await call('GET', '/runs/' + runId, tenantId);
    if (r.status === 200 && r.body.found && TERMINAL_OK.includes(r.body.state)) return r.body;
    if (Date.now() > deadline) {
      throw new Error('run ' + runId + ' not terminal: ' + JSON.stringify(r.body));
    }
    await new Promise(res => setTimeout(res, 50));
  }
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-e2e-'));
  runsDir = path.join(tmp, 'runs');
  logsDir = path.join(tmp, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
  const deps = await buildDeps(
    {
      AAL_RUNS_DIR: runsDir,
      AAL_LOGS_DIR: logsDir,
      AAL_TENANT_STORE: path.join(tmp, 'tenant-store.json'),
      JWT_SECRET: SECRET,
      JWT_ALG: 'HS256',
    },
    { adapters: stubs() }
  );
  server = createServer(deps);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});

afterAll(async () => {
  await new Promise(r => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

test('POST /runs with a funded wallet returns 200, the run reaches OWNER_UAT, and the wallet is debited', async () => {
  creditWallet(runsDir, createTenantContext('tenant-a'), { amountUsd: 20, idemKey: 'e2e-seed-a' });
  const start = await call('POST', '/runs', 'tenant-a', { prompt: 'e2e build', capUsd: 5 });
  expect(start.status).toBe(200);
  expect(start.body.state).toBe('INPUT_RUNNING');
  expect(start.body.capUsd).toBe(5);
  runIdA = start.body.runId;

  const terminal = await pollTerminal('tenant-a', runIdA);
  expect(terminal.state).toBe('OWNER_UAT');

  const report = JSON.parse(
    fs.readFileSync(path.join(runsDir, 'tenant-a', runIdA, 'cost-report.json'), 'utf8')
  );
  expect(report.finalState).toBe('OWNER_UAT');
  expect(fs.existsSync(path.join(runsDir, 'tenant-a', runIdA, 'snapshot.json'))).toBe(false);

  const debits = readTenantLedger(runsDir, createTenantContext('tenant-a')).filter(r => r.kind === 'debit');
  expect(debits.length).toBeGreaterThan(0);
  expect(debits.every(r => r.run_id === runIdA)).toBe(true);
  expect(balanceOf(runsDir, createTenantContext('tenant-a'))).toBeLessThan(20);
});

test('cap refusal over HTTP: zero and above-max caps return 400 and create no run directory', async () => {
  const before = fs.readdirSync(path.join(runsDir, 'tenant-a')).length;
  const zero = await call('POST', '/runs', 'tenant-a', { capUsd: 0 });
  const huge = await call('POST', '/runs', 'tenant-a', { capUsd: 999 });
  expect(zero.status).toBe(400);
  expect(huge.status).toBe(400);
  expect(fs.readdirSync(path.join(runsDir, 'tenant-a')).length).toBe(before);
});

test('insufficient wallet over HTTP: a tenant with no credit gets 402 and no run is created', async () => {
  const start = await call('POST', '/runs', 'tenant-c', { capUsd: 5 });
  expect(start.status).toBe(402);
  expect(fs.existsSync(path.join(runsDir, 'tenant-c'))).toBe(false);
});

test('resume of a cleanly finished run returns 409 (no snapshot, nothing to resume)', async () => {
  const r = await call('POST', '/runs/' + runIdA + '/resume', 'tenant-a', {});
  expect(r.status).toBe(409);
});

test('tenant B cannot see, resume or disturb tenant A run', async () => {
  const reportPath = path.join(runsDir, 'tenant-a', runIdA, 'cost-report.json');
  const before = fs.readFileSync(reportPath, 'utf8');

  const get = await call('GET', '/runs/' + runIdA, 'tenant-b');
  expect(get.status).toBe(200);
  expect(get.body.found).toBe(false);

  const resume = await call('POST', '/runs/' + runIdA + '/resume', 'tenant-b', {});
  expect(resume.status).toBe(404);

  expect(fs.readFileSync(reportPath, 'utf8')).toBe(before);
  const list = await call('GET', '/runs', 'tenant-b');
  expect(list.body.runs).toEqual([]);
});

test('traversal runId is rejected with 404 on resume and reported not-found on GET', async () => {
  const resume = await call('POST', '/runs/..%2F..%2Ftenant-a%2F' + runIdA + '/resume', 'tenant-a', {});
  expect(resume.status).toBe(404);
  const get = await call('GET', '/runs/..%2F..%2Ftenant-a%2F' + runIdA, 'tenant-a');
  expect(get.status).toBe(200);
  expect(get.body.found).toBe(false);
});

test('unauthenticated POST /runs fails closed with 401 and starts nothing', async () => {
  const before = fs.readdirSync(path.join(runsDir, 'tenant-a')).length;
  const r = await call('POST', '/runs', null, { capUsd: 5 });
  expect(r.status).toBe(401);
  expect(fs.readdirSync(path.join(runsDir, 'tenant-a')).length).toBe(before);
});
