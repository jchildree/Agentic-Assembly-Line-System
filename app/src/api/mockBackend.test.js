const { createMockBackend } = require('./mockBackend');
const { createBackendClient } = require('./backendClient');

function clientOver(backend) {
  return createBackendClient({ fetch: backend.fetch, baseUrl: 'https://mock.test', getToken: () => 'mock-jwt' });
}

test('getWallet returns a balance and avg run cost', async () => {
  const client = clientOver(createMockBackend({ balanceUsd: 42.18, avgRunCostUsd: 4.5 }));
  const w = await client.getWallet();
  expect(w.balanceUsd).toBeCloseTo(42.18);
  expect(w.avgRunCostUsd).toBeCloseTo(4.5);
});

test('a run advances one phase per poll and completes with artifacts', async () => {
  const client = clientOver(createMockBackend());
  const { runId } = await client.startRun({ prompt: 'build X', capUsd: 100 });

  const states = [];
  let run;
  for (let i = 0; i < 5; i++) {
    run = await client.getRun(runId);
    states.push(run.state);
  }
  // Input -> Build -> QA -> UAT -> OWNER_UAT (done)
  expect(states).toEqual(['BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING', 'OWNER_UAT', 'OWNER_UAT']);
  expect(run.artifacts).toEqual(['handover.md', 'build.zip']);
  expect(run.spentUsd).toBeCloseTo(4.5);
});

test('a low cap pauses the run; resume lets it proceed past the boundary', async () => {
  const client = clientOver(createMockBackend());
  const { runId } = await client.startRun({ prompt: 'build X', capUsd: 2 }); // input 1, build 2 -> 3 > 2

  await client.getRun(runId);            // completes input (spent 1)
  const paused = await client.getRun(runId); // build would push to 3 > cap 2 -> pause
  expect(paused.paused).toBe(true);
  expect(paused.state).toBe('BUILD_RUNNING');

  await client.resumeRun(runId);
  const afterResume = await client.getRun(runId); // skips the boundary once -> build runs
  expect(afterResume.paused).toBe(false);
  expect(afterResume.state).toBe('QA_RUNNING');
});

test('top up increases the wallet balance', async () => {
  const backend = createMockBackend({ balanceUsd: 10 });
  const client = clientOver(backend);
  const out = await client.createTopUp({ amountUsd: 15 });
  expect(out.balanceUsd).toBeCloseTo(25);
  expect((await client.getWallet()).balanceUsd).toBeCloseTo(25);
});
