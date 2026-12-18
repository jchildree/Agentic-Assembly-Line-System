'use strict';

const { createServer } = require('../server');

test('unhandled error returns 500 with a generic body and no stack', async () => {
  const srv = createServer({
    apiRouter: async () => { throw new Error('secret internals'); },
    webhookHandler: async () => ({ status: 200, body: {} }),
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const res = await fetch('http://127.0.0.1:' + port + '/wallet');
  const json = await res.json();
  await new Promise(r => srv.close(r));
  expect(res.status).toBe(500);
  expect(json).toEqual({ error: 'internal' });
  expect(JSON.stringify(json)).not.toMatch(/at .*\.js/);
});
