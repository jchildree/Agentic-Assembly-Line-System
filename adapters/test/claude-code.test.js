const mockCreate = jest.fn().mockResolvedValue({
  content: [{ type: 'text', text: 'mock response' }],
  usage: { input_tokens: 10, output_tokens: 5 }
});

jest.mock('@anthropic-ai/sdk', () =>
  jest.fn().mockImplementation(() => ({ messages: { create: mockCreate } }))
);

jest.mock('../../orchestrator/build-ai-loop', () => ({
  runBuildAI: jest.fn().mockResolvedValue({
    reportFilePath: 'vault/proj/handover/h.md',
    status: 'OK',
    envelopeStatus: 'READY',
    costEstimate: { provider: 'claude', tier: 'ultra', usd: 0.01, tokens_in: 100, tokens_out: 50, raw: {} }
  })
}));

const { runAgent } = require('../claude-code');
const { runBuildAI } = require('../../orchestrator/build-ai-loop');

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  jest.clearAllMocks();
});

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

test('runAgent throws when ANTHROPIC_API_KEY is missing', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  await expect(runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' }))
    .rejects.toThrow('ANTHROPIC_API_KEY');
});

test('runAgent calls runBuildAI with chat + runId + vaultRoot', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', vaultRoot: 'vault' });
  expect(runBuildAI).toHaveBeenCalledTimes(1);
  const args = runBuildAI.mock.calls[0][0];
  expect(args.runId).toBe('r1');
  expect(args.vaultRoot).toBe('vault');
  expect(args.chat).toBeDefined();
});

test('runAgent returns result from runBuildAI', async () => {
  const result = await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  expect(result.status).toBe('OK');
  expect(result.costEstimate.tier).toBe('ultra');
});

test('runAgent passes inputHandoverPath when handoverFilePath is set', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/prev.md', runId: 'r2', agentId: 'build-ai' });
  const args = runBuildAI.mock.calls[0][0];
  expect(args.inputHandoverPath).toBe('vault/proj/handover/prev.md');
});

test('runAgent uses CLAUDE_MODEL env var when set', async () => {
  process.env.CLAUDE_MODEL = 'claude-opus-4-8';
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const args = runBuildAI.mock.calls[0][0];
  expect(args.chat).toBeDefined();
  expect(typeof args.chat.sendMessage).toBe('function');
  // Verify the model actually reaches messages.create
  const resp = await args.chat.sendMessage('test');
  expect(mockCreate).toHaveBeenCalledWith(
    expect.objectContaining({ model: 'claude-opus-4-8' })
  );
  delete process.env.CLAUDE_MODEL;
});
