const mockCreate = jest.fn().mockResolvedValue({
  choices: [{ message: { content: JSON.stringify({ action: 'qa-approved', findings: [], open_issues: [], summary: 'Looks good.' }) } }],
  usage: { prompt_tokens: 20, completion_tokens: 10 }
});

jest.mock('openai', () =>
  jest.fn().mockImplementation(() => ({ chat: { completions: { create: mockCreate } } }))
);

jest.mock('../../orchestrator/qa-ai-loop', () => ({
  runQAAI: jest.fn().mockResolvedValue({
    reportFilePath: 'vault/proj/docs/qa-report-r1.html',
    status: 'OK',
    envelopeStatus: 'READY',
    costEstimate: { provider: 'openai', tier: 'standard', usd: 0.001, tokens_in: 20, tokens_out: 10, raw: {} }
  })
}));

jest.mock('../../orchestrator/artifact-log', () => ({
  appendEntry: jest.fn()
}));

const { runAgent, createChatInterface } = require('../qa-ai');
const { runQAAI } = require('../../orchestrator/qa-ai-loop');
const { appendEntry } = require('../../orchestrator/artifact-log');

beforeEach(() => {
  process.env.OPENAI_API_KEY = 'test-key';
  jest.clearAllMocks();
});

afterEach(() => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_MODEL;
});

test('runAgent throws when OPENAI_API_KEY is missing', async () => {
  delete process.env.OPENAI_API_KEY;
  await expect(runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'qa-ai' }))
    .rejects.toThrow('OPENAI_API_KEY');
});

test('runAgent calls runQAAI with chat + runId + vaultRoot', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'qa-ai', vaultRoot: 'vault' });
  expect(runQAAI).toHaveBeenCalledTimes(1);
  const args = runQAAI.mock.calls[0][0];
  expect(args.runId).toBe('r1');
  expect(args.vaultRoot).toBe('vault');
  expect(typeof args.chat.sendMessage).toBe('function');
});

test('runAgent returns result from runQAAI', async () => {
  const result = await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'qa-ai' });
  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(result.costEstimate.provider).toBe('openai');
});

test('runAgent passes buildHandoverPath when handoverFilePath is set', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/prev.md', runId: 'r2', agentId: 'qa-ai' });
  const args = runQAAI.mock.calls[0][0];
  expect(args.buildHandoverPath).toBe('vault/proj/handover/prev.md');
});

test('runAgent passes workDir to runQAAI', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r-wd', agentId: 'qa-ai', workDir: '/some/work/dir' });
  const args = runQAAI.mock.calls[0][0];
  expect(args.workDir).toBe('/some/work/dir');
});

test('runAgent calls appendEntry when handoverFilePath is provided', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/build.md', runId: 'r3', agentId: 'qa-ai', projectSlug: 'proj', vaultRoot: 'vault' });
  expect(appendEntry).toHaveBeenCalledWith('vault', 'proj', expect.stringContaining('build.md'));
});

test('runAgent does not call appendEntry when handoverFilePath is null', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r4', agentId: 'qa-ai' });
  expect(appendEntry).not.toHaveBeenCalled();
});

test('runAgent uses OPENAI_MODEL env var when set', async () => {
  process.env.OPENAI_MODEL = 'gpt-4o';
  await runAgent({ handoverFilePath: null, runId: 'r5', agentId: 'qa-ai' });
  const args = runQAAI.mock.calls[0][0];
  expect(args.chat).toBeDefined();
  await args.chat.sendMessage('test');
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-4o' }));
});

test('createChatInterface sendMessage adapts OpenAI usage to input_tokens/output_tokens', async () => {
  const fakeClient = { chat: { completions: { create: mockCreate } } };
  const chat = createChatInterface(fakeClient, 'gpt-4o-mini');
  const result = await chat.sendMessage('review this');
  expect(result.response.text()).toContain('qa-approved');
  expect(result.response.usage.input_tokens).toBe(20);
  expect(result.response.usage.output_tokens).toBe(10);
});

test('createChatInterface includes system message in first call', async () => {
  const fakeClient = { chat: { completions: { create: mockCreate } } };
  const chat = createChatInterface(fakeClient, 'gpt-4o-mini');
  await chat.sendMessage('hello');
  const messages = mockCreate.mock.calls[0][0].messages;
  expect(messages[0].role).toBe('system');
  expect(messages[0].content).toContain('QA AI');
});

test('createChatInterface retries on 429 status', async () => {
  const rateLimitErr = Object.assign(new Error('rate limited'), { status: 429 });
  mockCreate
    .mockRejectedValueOnce(rateLimitErr)
    .mockResolvedValueOnce({
      choices: [{ message: { content: '{"action":"qa-approved","findings":[],"open_issues":[],"summary":"ok"}' } }],
      usage: { prompt_tokens: 5, completion_tokens: 3 }
    });
  const fakeClient = { chat: { completions: { create: mockCreate } } };
  const chat = createChatInterface(fakeClient, 'gpt-4o-mini');
  const result = await chat.sendMessage('test');
  expect(result.response.text()).toContain('qa-approved');
  expect(mockCreate).toHaveBeenCalledTimes(2);
});

test('createChatInterface throws on 401 without retry', async () => {
  const authErr = Object.assign(new Error('unauthorized'), { status: 401 });
  mockCreate.mockRejectedValueOnce(authErr);
  const fakeClient = { chat: { completions: { create: mockCreate } } };
  const chat = createChatInterface(fakeClient, 'gpt-4o-mini');
  await expect(chat.sendMessage('test')).rejects.toThrow('unauthorized');
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

const pathForMedia = require('path');

test('runAgent routes image product_type to the media path', async () => {
  jest.resetModules();
  process.env.OPENAI_API_KEY = 'test-key';

  const runQAMedia = jest.fn().mockResolvedValue({ status: 'OK', envelopeStatus: 'READY', reportFilePath: 'x', costEstimate: {} });
  const runQAAI = jest.fn().mockResolvedValue({ status: 'OK', envelopeStatus: 'READY', reportFilePath: 'x', costEstimate: {} });

  jest.doMock('../../orchestrator/qa-media-loop', () => ({ runQAMedia }));
  jest.doMock('../../orchestrator/qa-ai-loop', () => ({ runQAAI }));
  jest.doMock('../../orchestrator/handover-producer', () => ({
    readAndValidateHandover: () => ({
      product_type: 'image',
      acceptance_criteria: [{ id: 'AC-03-01', description: 'A red banner.' }]
    }),
    readHandoverBody: () => 'a cartoon hamburger with a smiling face',
    buildOutPath: jest.fn(), buildEnvelope: jest.fn(), writeHandover: jest.fn(), pinSourceFiles: jest.fn()
  }));
  jest.doMock('openai', () => function OpenAI() { return { images: { generate: jest.fn() }, chat: { completions: { create: jest.fn() } } }; });

  const { runAgent } = require('../qa-ai');
  await runAgent({ handoverFilePath: pathForMedia.join('vault', 'proj', 'handover', 'in.md'), runId: 'r1', projectSlug: 'proj', vaultRoot: 'vault', workDir: 'work' });

  expect(runQAMedia).toHaveBeenCalledTimes(1);
  expect(runQAAI).not.toHaveBeenCalled();
  const callArgs = runQAMedia.mock.calls[0][0];
  expect(callArgs.productType).toBe('image');
  expect(callArgs.requestSummary).toBe('a cartoon hamburger with a smiling face');

  jest.dontMock('../../orchestrator/qa-media-loop');
  jest.dontMock('../../orchestrator/qa-ai-loop');
  jest.dontMock('../../orchestrator/handover-producer');
  jest.dontMock('openai');
});
