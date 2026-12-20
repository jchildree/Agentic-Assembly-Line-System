const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServices } = require('../services');
const { createApiRouter } = require('../api-router');
const { createTenantContext } = require('../tenant-scope');
const { writeSnapshot } = require('../snapshot');

const A = createTenantContext('tenant-a');
const B = createTenantContext('tenant-b');

function setup() {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-sec-'));
  writeSnapshot(path.join(runsDir, 'tenant-a'), 'run-1', { state: 'BUILD_RUNNING', totalCostUsd: 1, reason: null });
  const resumer = jest.fn(async () => {});
  const services = createServices({ runsDir, runExecutor: jest.fn(async () => {}), runResumer: resumer });
  const auth = (token) => {
    if (token === 'a') return { tenantContext: A };
    if (token === 'b') return { tenantContext: B };
    throw new Error('bad');
  };
  const handle = createApiRouter({ authenticate: auth, services });
  const call = (tok, method, p) => handle({ method, path: p, headers: { authorization: 'Bearer ' + tok }, body: {} });
  return { call, resumer, runsDir };
}

test('owner sees its run, other tenant sees none and cannot fetch it', async () => {
  const { call } = setup();
  expect((await call('a', 'GET', '/runs')).body.runs.map(r => r.runId)).toEqual(['run-1']);
  expect((await call('b', 'GET', '/runs')).body.runs).toEqual([]);
  const own = await call('a', 'GET', '/runs/run-1');
  expect(own.status).toBe(200);
  expect(own.body.found).toBe(true);
  const cross = await call('b', 'GET', '/runs/run-1');
  expect(cross.body.found).toBe(false);
  expect(cross.body.state).toBeNull();
});

test('path traversal in the run id never resolves to another tenant run', async () => {
  const { call } = setup();
  for (const id of ['..%2Ftenant-a%2Frun-1', '..', '%2e%2e%2Ftenant-a%2Frun-1', 'run-1%00', 'a%5Cb']) {
    const out = await call('b', 'GET', '/runs/' + id);
    expect(out.body.found).toBe(false);
    expect(out.body.state).toBeNull();
    const resume = await call('b', 'POST', '/runs/' + id + '/resume');
    expect(resume.status).toBe(404);
  }
});

test('resume only works for a run that exists under the caller tenant', async () => {
  const { call, resumer } = setup();
  const cross = await call('b', 'POST', '/runs/run-1/resume');
  expect(cross.status).toBe(404);
  expect(resumer).not.toHaveBeenCalled();
  const own = await call('a', 'POST', '/runs/run-1/resume');
  expect(own.status).toBe(200);
  expect(resumer).toHaveBeenCalledTimes(1);
  expect(resumer.mock.calls[0][0].tenantContext.tenantId).toBe('tenant-a');
});

test('unauthenticated requests never reach the run services', async () => {
  const { call } = setup();
  expect((await call('nope', 'GET', '/runs')).status).toBe(401);
  expect((await call('nope', 'GET', '/runs/run-1')).status).toBe(401);
});

test('startRun rejects a non-string or oversized prompt', async () => {
  const { runsDir } = setup();
  const services = createServices({ runsDir, runExecutor: jest.fn(), config: { requireBalance: false } });
  await expect(services.startRun(A, { prompt: { a: 1 } })).rejects.toThrow(/prompt/);
  await expect(services.startRun(A, { prompt: 'x'.repeat(20001) })).rejects.toThrow(/prompt/);
  expect((await services.startRun(A, { prompt: 'ok' })).runId).toBeTruthy();
});
