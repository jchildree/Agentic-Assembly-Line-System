const { createApiRouter } = require('../api-router');

const TENANT = { tenantId: 'tenant-a' };

function mockServices() {
  return {
    getWallet: jest.fn(async () => ({ balanceUsd: 42, avgRunCostUsd: 4.5 })),
    startRun: jest.fn(async () => ({ runId: 'run-9' })),
    getRun: jest.fn(async () => ({ runId: 'run-9', state: 'BUILD_RUNNING' })),
    resumeRun: jest.fn(async () => ({ ok: true })),
    listRuns: jest.fn(async () => []),
    createTopUp: jest.fn(async () => ({ balanceUsd: 52 })),
  };
}

// authenticate: accepts 'good', rejects anything else (fail closed).
function authFor(token) {
  if (token !== 'good') throw new Error('bad token');
  return { tenantContext: TENANT, tier: 'pro', claims: { tenant_id: 'tenant-a' } };
}

function build() {
  const services = mockServices();
  const handle = createApiRouter({ authenticate: authFor, services });
  return { services, handle };
}

function authd(method, path, body) {
  return { method, path, headers: { Authorization: 'Bearer good' }, body };
}

test('validates authenticate + the full service set', () => {
  expect(() => createApiRouter({ services: mockServices() })).toThrow(/authenticate/);
  expect(() => createApiRouter({ authenticate: authFor, services: { getWallet: () => {} } })).toThrow(/services/);
});

test('a missing or invalid token returns 401 and calls no service', async () => {
  const { services, handle } = build();
  const noTok = await handle({ method: 'GET', path: '/wallet', headers: {} });
  const badTok = await handle({ method: 'GET', path: '/wallet', headers: { Authorization: 'Bearer nope' } });
  expect(noTok.status).toBe(401);
  expect(badTok.status).toBe(401);
  expect(services.getWallet).not.toHaveBeenCalled();
});

test('GET /wallet authenticates then returns the wallet view', async () => {
  const { services, handle } = build();
  const res = await handle(authd('GET', '/wallet'));
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ balanceUsd: 42, avgRunCostUsd: 4.5 });
  expect(services.getWallet).toHaveBeenCalledWith(TENANT); // tenantContext from the token
});

test('POST /runs passes the body and returns the run id', async () => {
  const { services, handle } = build();
  const res = await handle(authd('POST', '/runs', { prompt: 'build X', capUsd: 5 }));
  expect(res.status).toBe(200);
  expect(res.body.runId).toBe('run-9');
  expect(services.startRun).toHaveBeenCalledWith(TENANT, { prompt: 'build X', capUsd: 5 });
});

test('GET /runs/:id and POST /runs/:id/resume route with the decoded id and tenant', async () => {
  const { services, handle } = build();
  await handle(authd('GET', '/runs/run-9'));
  expect(services.getRun).toHaveBeenCalledWith(TENANT, 'run-9');
  await handle(authd('POST', '/runs/run-9/resume'));
  expect(services.resumeRun).toHaveBeenCalledWith(TENANT, 'run-9');
});

test('GET /runs lists history; POST /wallet/topup tops up', async () => {
  const { services, handle } = build();
  expect((await handle(authd('GET', '/runs'))).status).toBe(200);
  expect(services.listRuns).toHaveBeenCalledWith(TENANT);
  const res = await handle(authd('POST', '/wallet/topup', { amountUsd: 10 }));
  expect(res.body.balanceUsd).toBe(52);
  expect(services.createTopUp).toHaveBeenCalledWith(TENANT, { amountUsd: 10 });
});

test('an unknown route returns 404', async () => {
  const { handle } = build();
  expect((await handle(authd('DELETE', '/wallet'))).status).toBe(404);
  expect((await handle(authd('GET', '/nope'))).status).toBe(404);
});

test('a service error returns 500 (not a leaked stack to the client)', async () => {
  const services = mockServices();
  services.getWallet = jest.fn(async () => { throw new Error('db down'); });
  const handle = createApiRouter({ authenticate: authFor, services });
  const res = await handle(authd('GET', '/wallet'));
  expect(res.status).toBe(500);
  expect(res.body.error).toBe('internal');
});

test('the client cannot pick its own tenant -- the token decides', async () => {
  const { services, handle } = build();
  // Even if the body claims another tenant, the service gets the token's tenant.
  await handle({ method: 'POST', path: '/runs', headers: { Authorization: 'Bearer good' }, body: { prompt: 'x', capUsd: 1, tenant_id: 'tenant-evil' } });
  expect(services.startRun.mock.calls[0][0]).toBe(TENANT);
});
