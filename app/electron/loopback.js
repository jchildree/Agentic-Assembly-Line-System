'use strict';

const http = require('http');

const CALLBACK_TIMEOUT_MS = 120_000;
const DONE_HTML = '<h2>Login complete. You may close this tab.</h2>';
const FAILED_HTML = '<h2>Login failed. You may close this tab and try again.</h2>';

function makeAwaitRedirect(port, {
  createServer = http.createServer,
  timeoutMs = CALLBACK_TIMEOUT_MS,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  return () => new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let server = null;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeoutFn(timer);
      if (server && server.listening) server.close();
      if (err) reject(err); else resolve(value);
    };

    server = createServer((req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (url.pathname !== '/callback') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (settled) {
        res.writeHead(409, { 'Content-Type': 'text/html' });
        res.end(FAILED_HTML);
        return;
      }
      const error = url.searchParams.get('error');
      res.writeHead(error ? 400 : 200, { 'Content-Type': 'text/html' });
      res.end(error ? FAILED_HTML : DONE_HTML);
      if (error) {
        finish(new Error(url.searchParams.get('error_description') || error));
        return;
      }
      finish(null, { code: url.searchParams.get('code'), state: url.searchParams.get('state') });
    });

    server.on('error', (err) => finish(err));
    server.listen(port, '127.0.0.1');
    timer = setTimeoutFn(() => finish(new Error('auth timeout after 120s')), timeoutMs);
  });
}

module.exports = { makeAwaitRedirect, CALLBACK_TIMEOUT_MS };
