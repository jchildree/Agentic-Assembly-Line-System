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

jest.mock('../gemini-session', () => ({
  loadHistory: jest.fn().mockReturnValue([]),
  saveHistory: jest.fn(),
  sessionPath: jest.fn()
}));

const { runAgent } = require('../gemini');
const { runInputAI } = require('../../orchestrator/input-ai-loop');
const geminiSession = require('../gemini-session');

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

test('runAgent loads prior history and passes it through to the chat as initialHistory', async () => {
  const prior = [{ role: 'user', parts: [{ text: 'earlier turn' }] }];
  geminiSession.loadHistory.mockReturnValueOnce(prior);
  await runAgent({ handoverFilePath: null, runId: 'r-hist', agentId: 'input-ai', runsDir: 'runs' });
  expect(geminiSession.loadHistory).toHaveBeenCalledWith('runs', 'r-hist');
  const args = runInputAI.mock.calls[0][0];
  expect(args.chat.getHistory()).toEqual(prior);
});

test('runAgent saves the chat history after runInputAI resolves', async () => {
  await runAgent({ handoverFilePath: null, runId: 'r-save', agentId: 'input-ai', runsDir: 'runs' });
  expect(geminiSession.saveHistory).toHaveBeenCalledTimes(1);
  const [dir, id] = geminiSession.saveHistory.mock.calls[0];
  expect(dir).toBe('runs');
  expect(id).toBe('r-save');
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

describe('createGeminiChatInterface', () => {
  const { createGeminiChatInterface } = require('../gemini');

  function makeGeminiChat(responses) {
    let call = 0;
    return {
      sendMessage: jest.fn(async () => {
        const r = responses[call++];
        if (r instanceof Error) throw r;
        return { response: r };
      })
    };
  }

  function makeModel(responses) {
    const chat = makeGeminiChat(responses);
    return { model: { startChat: () => chat }, chat };
  }

  function fakeResponse(text = 'ok') {
    return {
      text: () => text,
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      candidates: []
    };
  }

  test('returns wrapped response on success', async () => {
    const { model, chat } = makeModel([fakeResponse('hello')]);
    const iface = createGeminiChatInterface(model);
    const result = await iface.sendMessage('ping');
    expect(result.response.text()).toBe('hello');
    expect(result.response.usageMetadata.promptTokenCount).toBe(10);
  });

  test('retries on 429 and succeeds on subsequent attempt', async () => {
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    const { model, chat } = makeModel([err, err, fakeResponse('pong')]);
    const iface = createGeminiChatInterface(model, { logRetry: jest.fn(), retryOptions: { baseBackoffMs: 0 } });
    const result = await iface.sendMessage('ping');
    expect(result.response.text()).toBe('pong');
    expect(chat.sendMessage).toHaveBeenCalledTimes(3);
  });

  test('calls logRetry on each retry with statusCode', async () => {
    const logRetry = jest.fn();
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    const { model } = makeModel([err, fakeResponse('ok')]);
    await createGeminiChatInterface(model, { logRetry }).sendMessage('ping');
    expect(logRetry).toHaveBeenCalledTimes(1);
    expect(logRetry).toHaveBeenCalledWith(expect.any(Number), 429);
  });

  test('propagates 401 immediately without retrying', async () => {
    const err = Object.assign(new Error('unauthorized'), { status: 401 });
    const { model, chat } = makeModel([err]);
    await expect(createGeminiChatInterface(model).sendMessage('ping')).rejects.toThrow('unauthorized');
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
  });

  test('throws exhausted error after max retries', async () => {
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    const retryable = Array(10).fill(err);
    const { model } = makeModel(retryable);
    await expect(
      createGeminiChatInterface(model, { retryOptions: { baseBackoffMs: 0 } }).sendMessage('ping')
    ).rejects.toThrow('retries exhausted');
  });

  test('createGeminiChatInterface throws STALL error when model hangs', async () => {
    const hangingChat = {
      sendMessage: () => new Promise(() => {})
    };
    const model = {
      startChat: () => hangingChat
    };

    const chat = createGeminiChatInterface(model, {
      retryOptions: { maxRetries: 0, budgetMs: 60_000 },
      stallMs: 50
    });

    const err = await chat.sendMessage('hello').catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('STALL');
  }, 3000);

  test('getHistory() records user + model turns from sendMessage', async () => {
    const { model } = makeModel([fakeResponse('answer one'), fakeResponse('answer two')]);
    const iface = createGeminiChatInterface(model);
    await iface.sendMessage('question one');
    await iface.sendMessage('question two');
    expect(iface.getHistory()).toEqual([
      { role: 'user', parts: [{ text: 'question one' }] },
      { role: 'model', parts: [{ text: 'answer one' }] },
      { role: 'user', parts: [{ text: 'question two' }] },
      { role: 'model', parts: [{ text: 'answer two' }] },
    ]);
  });

  test('initialHistory seeds startChat and getHistory()', () => {
    const seed = [{ role: 'user', parts: [{ text: 'remembered' }] }];
    let startOpts = null;
    const model = { startChat: (opts) => { startOpts = opts; return makeGeminiChat([]); } };
    const iface = createGeminiChatInterface(model, { initialHistory: seed });
    expect(startOpts.history).toEqual(seed);
    expect(iface.getHistory()).toEqual(seed);
  });

  test('compress() resets getHistory() to the two-entry summary', async () => {
    const { model } = makeModel([fakeResponse('a')]);
    const iface = createGeminiChatInterface(model);
    await iface.sendMessage('q');
    iface.compress('Summary text.');
    const hist = iface.getHistory();
    expect(hist).toHaveLength(2);
    expect(hist[1].parts[0].text).toBe('Summary text.');
  });

  test('createGeminiChatInterface has a compress() method that restarts chat session', () => {
    let chatCallCount = 0;
    let lastStartChatOpts = null;
    const model = {
      startChat: (opts) => {
        chatCallCount++;
        lastStartChatOpts = opts;
        return {
          sendMessage: async () => ({
            response: {
              text: () => 'ok',
              usageMetadata: {},
              candidates: []
            }
          })
        };
      }
    };

    const chat = createGeminiChatInterface(model);
    expect(typeof chat.compress).toBe('function');

    chat.compress('Summary of conversation so far.');
    expect(chatCallCount).toBe(2); // initial startChat + one restart
    expect(lastStartChatOpts).toBeDefined();
    expect(Array.isArray(lastStartChatOpts.history)).toBe(true);
    expect(lastStartChatOpts.history.length).toBe(2);
    expect(lastStartChatOpts.history[0].role).toBe('user');
    expect(lastStartChatOpts.history[1].role).toBe('model');
    expect(lastStartChatOpts.history[1].parts[0].text).toBe('Summary of conversation so far.');
  });
});
