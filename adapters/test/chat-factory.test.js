'use strict';

const { createRetryChatInterface } = require('../chat-factory');

function makeOpts(overrides = {}) {
  return {
    extractText: (r) => r.text,
    extractUsage: (r) => ({ input_tokens: 0, output_tokens: 0 }),
    exhaustedMessage: 'retries exhausted',
    stall: overrides.stall !== undefined ? overrides.stall : 5 * 60 * 1000,
    ...overrides
  };
}

test('returns response text on success', async () => {
  const callFn = jest.fn().mockResolvedValue({ text: 'hello', usage: {} });
  const iface = createRetryChatInterface(callFn, makeOpts());
  const result = await iface.sendMessage('ping');
  expect(result.response.text()).toBe('hello');
});

test('stall throws immediately with code STALL and does not retry', async () => {
  let calls = 0;
  const callFn = jest.fn(() => {
    calls++;
    return new Promise(() => {});
  });
  const iface = createRetryChatInterface(callFn, makeOpts({ stall: 10 }));
  await expect(iface.sendMessage('ping')).rejects.toMatchObject({ code: 'STALL' });
  expect(calls).toBe(1);
});

test('stall error message includes timeout duration', async () => {
  const callFn = jest.fn(() => new Promise(() => {}));
  const iface = createRetryChatInterface(callFn, makeOpts({ stall: 10 }));
  await expect(iface.sendMessage('ping')).rejects.toThrow('no response after');
});

test('401 propagates immediately without retry', async () => {
  const err = Object.assign(new Error('unauthorized'), { status: 401 });
  let calls = 0;
  const callFn = jest.fn(async () => { calls++; throw err; });
  const iface = createRetryChatInterface(callFn, makeOpts());
  await expect(iface.sendMessage('ping')).rejects.toThrow('unauthorized');
  expect(calls).toBe(1);
});

test('429 retries and eventually succeeds', async () => {
  let calls = 0;
  const callFn = jest.fn(async () => {
    calls++;
    if (calls < 3) { const e = Object.assign(new Error('rate limit'), { status: 429 }); throw e; }
    return { text: 'ok', usage: {} };
  });
  const iface = createRetryChatInterface(callFn, makeOpts({ stall: 99999, retryOptions: { baseBackoffMs: 0 } }));
  const result = await iface.sendMessage('ping');
  expect(result.response.text()).toBe('ok');
  expect(calls).toBe(3);
});
