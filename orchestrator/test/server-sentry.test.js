'use strict';

const mockCaptureException = jest.fn();
const mockInit = jest.fn();
jest.mock('@sentry/node', () => ({
  init: (...args) => mockInit(...args),
  captureException: (...args) => mockCaptureException(...args),
}));

const http = require('http');
const { createServer } = require('../server');

beforeEach(() => { mockCaptureException.mockClear(); mockInit.mockClear(); });

test('createServer reports an unhandled request error to Sentry', async () => {
  const boom = new Error('boom');
  const srv = createServer({
    apiRouter: async () => { throw boom; },
    webhookHandler: async () => ({ status: 200, body: {} }),
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/wallet', method: 'GET' }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
  await new Promise(r => srv.close(r));
  expect(status).toBe(500);
  expect(mockCaptureException).toHaveBeenCalledWith(boom);
});
