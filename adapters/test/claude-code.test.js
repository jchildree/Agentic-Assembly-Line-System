const MOCK_RESPONSE = JSON.stringify({
  result: 'mock response',
  session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  usage: { input_tokens: 10, output_tokens: 5 }
});

jest.mock('child_process', () => ({
  execFile: jest.fn((cmd, args, opts, callback) => {
    callback(null, MOCK_RESPONSE, '');
  })
}));

jest.mock('../../orchestrator/build-ai-loop', () => ({
  runBuildAI: jest.fn().mockResolvedValue({
    reportFilePath: 'vault/proj/handover/h.md',
    status: 'OK',
    envelopeStatus: 'READY',
    costEstimate: { provider: 'claude', tier: 'high', usd: 0.01, tokens_in: 100, tokens_out: 50, raw: {} }
  })
}));

const { runAgent } = require('../claude-code');
const { runBuildAI } = require('../../orchestrator/build-ai-loop');

function mockExecFile() {
  return jest.requireMock('child_process').execFile;
}

beforeEach(() => jest.clearAllMocks());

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
  expect(result.costEstimate.tier).toBe('high');
});

test('runAgent passes inputHandoverPath when handoverFilePath is set', async () => {
  await runAgent({ handoverFilePath: 'vault/proj/handover/prev.md', runId: 'r2', agentId: 'build-ai' });
  const args = runBuildAI.mock.calls[0][0];
  expect(args.inputHandoverPath).toBe('vault/proj/handover/prev.md');
});

test('chat.sendMessage on first call uses --session-id and --system-prompt', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const call = mockExecFile().mock.calls[0];
  const args = call[0] === 'claude' ? call[1] : [];
  expect(args).toContain('--session-id');
  expect(args).toContain('--system-prompt');
  expect(args).toContain('--output-format');
});

test('chat.sendMessage on second call uses --resume', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('first');
  mockExecFile().mockClear();
  await chat.sendMessage('second');
  const args = mockExecFile().mock.calls[0][1];
  expect(args).toContain('--resume');
  expect(args).not.toContain('--session-id');
});

test('chat.sendMessage returns text and token counts', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  const result = await chat.sendMessage('hello');
  expect(result.response.text()).toBe('mock response');
  expect(result.response.usage.input_tokens).toBe(10);
  expect(result.response.usage.output_tokens).toBe(5);
});

test('chat.sendMessage surfaces cache_creation_input_tokens and cache_read_input_tokens', async () => {
  mockExecFile().mockImplementationOnce((cmd, args, opts, callback) => {
    callback(null, JSON.stringify({
      result: 'mock response',
      session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 200, cache_read_input_tokens: 1800 }
    }), '');
  });
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  const result = await chat.sendMessage('hello');
  expect(result.response.usage.cache_creation_input_tokens).toBe(200);
  expect(result.response.usage.cache_read_input_tokens).toBe(1800);
});

test('chat.sendMessage defaults cache fields to 0 when CLI omits them', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  const result = await chat.sendMessage('hello');
  expect(result.response.usage.cache_creation_input_tokens).toBe(0);
  expect(result.response.usage.cache_read_input_tokens).toBe(0);
});

test('chat.sendMessage includes --dangerously-skip-permissions when autoAcceptPermissions is true', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', autoAcceptPermissions: true });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const call = mockExecFile().mock.calls[0];
  const args = call[1];
  expect(args).toContain('--dangerously-skip-permissions');
});

test('chat.sendMessage omits --dangerously-skip-permissions when autoAcceptPermissions is false', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', autoAcceptPermissions: false });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const call = mockExecFile().mock.calls[0];
  const args = call[1];
  expect(args).not.toContain('--dangerously-skip-permissions');
});

test('chat.sendMessage sets cwd to workDir in execFile options', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', workDir: 'myproject-test-dir' });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const call = mockExecFile().mock.calls[0];
  const opts = call[2];
  expect(opts.cwd).toBe('myproject-test-dir');
});

test('chat.sendMessage appends --effort when agentCfg.reasoningEffort is set', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', agentCfg: { reasoningEffort: 'xhigh' } });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const args = mockExecFile().mock.calls[0][1];
  expect(args).toContain('--effort');
  expect(args[args.indexOf('--effort') + 1]).toBe('xhigh');
});

test('chat.sendMessage omits --effort when agentCfg.reasoningEffort is not set', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('hello');
  const args = mockExecFile().mock.calls[0][1];
  expect(args).not.toContain('--effort');
});

test('chat.sendMessage trusts a valid payload even when the CLI exits non-zero (#22)', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  const err = new Error('Command failed: claude -p'); err.code = 1;
  mockExecFile().mockImplementationOnce((cmd, args, opts, cb) => {
    cb(err, JSON.stringify({
      result: 'built the maze',
      session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      usage: { input_tokens: 1000, output_tokens: 500 },
    }), '');
  });
  const result = await chat.sendMessage('hello');
  // Work + spend recovered despite the non-zero exit.
  expect(result.response.text()).toBe('built the maze');
  expect(result.response.usage.input_tokens).toBe(1000);
  expect(result.response.usage.output_tokens).toBe(500);
});

test('chat.sendMessage rejects with diagnostics when the CLI errors with no usable stdout (#22)', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  const err = new Error('Command failed'); err.code = 1; err.signal = 'SIGTERM';
  mockExecFile().mockImplementationOnce((cmd, args, opts, cb) => cb(err, '', 'boom'));
  await expect(chat.sendMessage('hello')).rejects.toMatchObject({
    cliExitCode: 1,
    cliSignal: 'SIGTERM',
  });
});

test('chat.sendMessage rejects when the CLI succeeds but stdout is unparseable', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai' });
  const { chat } = runBuildAI.mock.calls[0][0];
  mockExecFile().mockImplementationOnce((cmd, args, opts, cb) => cb(null, 'not json at all', ''));
  await expect(chat.sendMessage('hello')).rejects.toThrow(/unparseable/i);
});

test('chat.sendMessage on --resume call also includes --effort when set', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r1', agentId: 'build-ai', agentCfg: { reasoningEffort: 'high' } });
  const { chat } = runBuildAI.mock.calls[0][0];
  await chat.sendMessage('first');
  mockExecFile().mockClear();
  await chat.sendMessage('second');
  const args = mockExecFile().mock.calls[0][1];
  expect(args).toContain('--resume');
  expect(args).toContain('--effort');
  expect(args[args.indexOf('--effort') + 1]).toBe('high');
});
