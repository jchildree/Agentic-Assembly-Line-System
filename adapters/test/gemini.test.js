jest.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: jest.fn().mockImplementation(() => ({
    getGenerativeModel: jest.fn().mockReturnValue({
      startChat: jest.fn().mockReturnValue({ sendMessage: jest.fn() })
    })
  }))
}));

jest.mock('../../orchestrator/input-ai-loop', () => ({
  runInputAI: jest.fn().mockResolvedValue({
    reportFilePath: 'vault/proj/handover/h.md',
    status: 'OK',
    envelopeStatus: 'READY',
    costEstimate: { provider: 'gemini', usd: 0.01, tokens_in: 100, tokens_out: 50, raw: {} }
  })
}));

const { runAgent } = require('../gemini');
const { runInputAI } = require('../../orchestrator/input-ai-loop');

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
  jest.clearAllMocks();
});

afterEach(() => {
  delete process.env.GEMINI_API_KEY;
});

test('runAgent throws when GEMINI_API_KEY is missing', async () => {
  delete process.env.GEMINI_API_KEY;
  await expect(runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'input-ai' }))
    .rejects.toThrow('GEMINI_API_KEY');
});

test('runAgent calls runInputAI with chat + runId + vaultRoot', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'input-ai', vaultRoot: 'vault' });
  expect(runInputAI).toHaveBeenCalledTimes(1);
  const args = runInputAI.mock.calls[0][0];
  expect(args.runId).toBe('r1');
  expect(args.vaultRoot).toBe('vault');
  expect(args.chat).toBeDefined();
});

test('runAgent passes priorHandover when handoverFilePath is set', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/prev.md', runId: 'r2', agentId: 'input-ai' });
  const args = runInputAI.mock.calls[0][0];
  expect(args.priorHandover).toBe('vault/proj/handover/prev.md');
});

test('runAgent returns the result from runInputAI', async () => {
  const result = await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'input-ai' });
  expect(result.status).toBe('OK');
  expect(result.costEstimate.provider).toBe('gemini');
});

test('runAgent uses GEMINI_MODEL env var when set', async () => {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  process.env.GEMINI_MODEL = 'gemini-1.5-pro';
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'input-ai' });
  const instance = GoogleGenerativeAI.mock.results[0].value;
  expect(instance.getGenerativeModel).toHaveBeenCalledWith(
    expect.objectContaining({ model: 'gemini-1.5-pro' })
  );
  delete process.env.GEMINI_MODEL;
});
