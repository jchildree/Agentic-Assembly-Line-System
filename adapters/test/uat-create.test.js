'use strict';

jest.mock('../../orchestrator/uat-create-loop', () => ({
  runUATCreate: jest.fn()
}));

const { runUATCreate } = require('../../orchestrator/uat-create-loop');
const { runAgent } = require('../uat-create');

beforeEach(() => jest.clearAllMocks());

test('runAgent passes correct args to runUATCreate', async () => {
  runUATCreate.mockResolvedValue({ status: 'OK' });

  await runAgent({
    handoverFilePath: '/fake/path.md',
    runId: 'r1',
    agentId: 'uat-create',
    projectSlug: 'proj',
    vaultRoot: '/vault'
  });

  expect(runUATCreate).toHaveBeenCalledTimes(1);
  const args = runUATCreate.mock.calls[0][0];
  expect(args.qaHandoverPath).toBe('/fake/path.md');
  expect(args.projectSlug).toBe('proj');
  expect(args.vaultRoot).toBe('/vault');
  expect(args.runId).toBe('r1');
  expect(args.handoverProducer).toBeDefined();
  expect(args.sorter).toBeDefined();
});

test('runAgent propagates return value from runUATCreate', async () => {
  const expected = {
    status: 'OK',
    reportFilePath: '/out.md',
    envelopeStatus: 'READY',
    costEstimate: { usd: 0 }
  };
  runUATCreate.mockResolvedValue(expected);

  const result = await runAgent({
    handoverFilePath: '/fake/path.md',
    runId: 'r1',
    agentId: 'uat-create'
  });

  expect(result).toEqual(expected);
});

test('runAgent uses default vaultRoot when not provided', async () => {
  runUATCreate.mockResolvedValue({ status: 'OK' });

  await runAgent({
    handoverFilePath: '/fake/path.md',
    runId: 'r1',
    agentId: 'uat-create'
  });

  const args = runUATCreate.mock.calls[0][0];
  expect(args.vaultRoot).toBe('vault');
});

test('runAgent requires no API key', async () => {
  runUATCreate.mockResolvedValue({ status: 'OK' });

  await expect(
    runAgent({ handoverFilePath: '/fake/path.md', runId: 'r1', agentId: 'uat-create' })
  ).resolves.not.toThrow();
});
