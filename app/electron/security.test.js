'use strict';

const fs = require('fs');
const path = require('path');
const {
  buildCsp,
  installCspHeader,
  installWindowGuards,
  isAllowedExternalUrl,
  isAllowedNavigation,
} = require('./security');

const PROD = { apiOrigin: 'https://greensidegaming.org', auth0Origin: 'https://*.auth0.com' };

test('production CSP forbids inline script and remote script, frames, and plugins', () => {
  const csp = buildCsp(PROD);
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain('connect-src \'self\' https://greensidegaming.org https://*.auth0.com');
});

test('dev CSP adds the Vite dev server and its websocket, and allows inline preamble', () => {
  const csp = buildCsp({ ...PROD, devServerOrigin: 'http://localhost:5173' });
  expect(csp).toContain('http://localhost:5173');
  expect(csp).toContain('ws://localhost:5173');
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
});

test('index.html meta CSP equals the production buildCsp output', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  expect(m).not.toBeNull();
  expect(m[1]).toBe(buildCsp(PROD));
});

test('installCspHeader adds CSP to main-frame responses only', () => {
  let handler;
  const session = { webRequest: { onHeadersReceived: (fn) => { handler = fn; } } };
  installCspHeader(session, 'default-src self');

  const cbMain = jest.fn();
  handler({ resourceType: 'mainFrame', responseHeaders: { 'X-A': ['1'] } }, cbMain);
  const main = cbMain.mock.calls[0][0].responseHeaders;
  expect(main['Content-Security-Policy']).toEqual(['default-src self']);
  expect(main['X-A']).toEqual(['1']);

  const cbScript = jest.fn();
  handler({ resourceType: 'script', responseHeaders: {} }, cbScript);
  expect(cbScript.mock.calls[0][0].responseHeaders['Content-Security-Policy']).toBeUndefined();
});

test('isAllowedExternalUrl allows only https on the allowlist, matching hostname exactly', () => {
  const hosts = ['greensidegaming.org', 'checkout.stripe.com'];
  expect(isAllowedExternalUrl('https://checkout.stripe.com/c/pay/abc', hosts)).toBe(true);
  expect(isAllowedExternalUrl('https://greensidegaming.org/download', hosts)).toBe(true);
  expect(isAllowedExternalUrl('http://checkout.stripe.com/c/pay', hosts)).toBe(false);
  expect(isAllowedExternalUrl('https://evil.greensidegaming.org.attacker.test/', hosts)).toBe(false);
  expect(isAllowedExternalUrl('https://evil.example/', hosts)).toBe(false);
  expect(isAllowedExternalUrl('javascript:alert(1)', hosts)).toBe(false);
  expect(isAllowedExternalUrl('not a url', hosts)).toBe(false);
});

test('isAllowedNavigation permits only the app files and the dev origin', () => {
  const opts = {
    devServerOrigin: 'http://localhost:5173',
    allowedFileUrls: ['file:///C:/app/dist/index.html'],
  };
  expect(isAllowedNavigation('file:///C:/app/dist/index.html', opts)).toBe(true);
  expect(isAllowedNavigation('file:///C:/evil/page.html', opts)).toBe(false);
  expect(isAllowedNavigation('http://localhost:5173/#/settings', opts)).toBe(true);
  expect(isAllowedNavigation('https://evil.example/', opts)).toBe(false);
  expect(isAllowedNavigation('http://localhost:9999/', opts)).toBe(false);
});

test('installWindowGuards denies window.open and opens only allowlisted https links externally', () => {
  const handlers = {};
  const webContents = {
    setWindowOpenHandler: (fn) => { handlers.open = fn; },
    on: (ev, fn) => { handlers[ev] = fn; },
  };
  const shell = { openExternal: jest.fn() };
  installWindowGuards(webContents, {
    shell,
    devServerOrigin: null,
    allowedFileUrls: ['file:///C:/app/dist/index.html'],
    allowedExternalHosts: ['checkout.stripe.com'],
  });

  expect(handlers.open({ url: 'https://checkout.stripe.com/c/pay/x' })).toEqual({ action: 'deny' });
  expect(shell.openExternal).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/x');

  expect(handlers.open({ url: 'https://evil.example/' })).toEqual({ action: 'deny' });
  expect(shell.openExternal).toHaveBeenCalledTimes(1);

  const nav = { preventDefault: jest.fn() };
  handlers['will-navigate'](nav, 'https://evil.example/');
  expect(nav.preventDefault).toHaveBeenCalledTimes(1);

  const ok = { preventDefault: jest.fn() };
  handlers['will-navigate'](ok, 'file:///C:/app/dist/index.html');
  expect(ok.preventDefault).not.toHaveBeenCalled();

  const redirect = { preventDefault: jest.fn() };
  handlers['will-redirect'](redirect, 'https://evil.example/');
  expect(redirect.preventDefault).toHaveBeenCalledTimes(1);
});
