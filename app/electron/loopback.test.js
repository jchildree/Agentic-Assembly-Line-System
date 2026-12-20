'use strict';

const http = require('http');
const net = require('net');
const { makeAwaitRedirect } = require('./loopback');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function hit(port, pathAndQuery) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathAndQuery, agent: false }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
  });
}

function fakeServer() {
  return { listening: false, listen() {}, on() {}, once() {}, close() {} };
}

function fakeRes() {
  return {
    statusCode: null,
    body: '',
    writeHead(code) { this.statusCode = code; },
    end(b) { this.body = b || ''; },
  };
}

test('resolves with code and state for a valid callback on the real loopback', async () => {
  const port = await freePort();
  let server;
  const waiting = makeAwaitRedirect(port, {
    createServer: (h) => (server = http.createServer(h)),
  })('expected');
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  const res = await hit(port, '/callback?code=abc&state=expected');
  expect(res.status).toBe(200);
  await expect(waiting).resolves.toEqual({ code: 'abc', state: 'expected' });
});

test('a callback with no state resolves with state null so the OAuth layer can reject it', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  const res = fakeRes();
  handler({ url: '/callback?code=abc' }, res);
  await expect(p).resolves.toEqual({ code: 'abc', state: null });
});

test('an error callback rejects with error_description', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  handler({ url: '/callback?error=access_denied&error_description=User+cancelled' }, fakeRes());
  await expect(p).rejects.toThrow('User cancelled');
});

test('a replayed callback after completion gets 409 and cannot change the result', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  const first = fakeRes();
  const replay = fakeRes();
  handler({ url: '/callback?code=first&state=s' }, first);
  handler({ url: '/callback?code=second&state=s' }, replay);
  expect(first.statusCode).toBe(200);
  expect(replay.statusCode).toBe(409);
  await expect(p).resolves.toEqual({ code: 'first', state: 's' });
});

test('a non-callback path is answered 404 and does not settle the promise', async () => {
  let handler;
  makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); }, setTimeoutFn: () => null })('s');
  const res = fakeRes();
  handler({ url: '/favicon.ico' }, res);
  expect(res.statusCode).toBe(404);
});

test('times out with a clear error and does not leak the timer on success', async () => {
  const port = await freePort();
  await expect(makeAwaitRedirect(port, { timeoutMs: 50 })('s')).rejects.toThrow(/auth timeout/);
});

test('clears the timeout timer when the callback arrives', async () => {
  let handler;
  const clearTimeoutFn = jest.fn();
  const p = makeAwaitRedirect(0, {
    createServer: (h) => { handler = h; return fakeServer(); },
    setTimeoutFn: () => 'timer-id',
    clearTimeoutFn,
  })('s');
  handler({ url: '/callback?code=c&state=s' }, fakeRes());
  await p;
  expect(clearTimeoutFn).toHaveBeenCalledWith('timer-id');
});
