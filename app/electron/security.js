'use strict';

const FONT_STYLE_SRC = 'https://fonts.googleapis.com';
const FONT_SRC = 'https://fonts.gstatic.com';

function buildCsp({ apiOrigin, auth0Origin, devServerOrigin } = {}) {
  const connect = ["'self'"];
  if (apiOrigin) connect.push(apiOrigin);
  if (auth0Origin) connect.push(auth0Origin);
  const script = ["'self'"];
  if (devServerOrigin) {
    connect.push(devServerOrigin, devServerOrigin.replace(/^http/, 'ws'));
    script.push("'unsafe-inline'");
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${FONT_STYLE_SRC}`,
    `font-src 'self' ${FONT_SRC}`,
    "img-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function installCspHeader(session, csp) {
  session.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame') {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });
}

function parse(raw) {
  try { return new URL(raw); } catch { return null; }
}

function isAllowedExternalUrl(raw, allowedHosts = []) {
  const u = parse(raw);
  return !!u && u.protocol === 'https:' && allowedHosts.includes(u.hostname);
}

function isAllowedNavigation(raw, { devServerOrigin = null, allowedFileUrls = [] } = {}) {
  const u = parse(raw);
  if (!u) return false;
  if (devServerOrigin && u.origin === devServerOrigin) return true;
  if (u.protocol === 'file:') return allowedFileUrls.includes(u.href);
  return false;
}

function installWindowGuards(webContents, {
  shell,
  devServerOrigin = null,
  allowedFileUrls = [],
  allowedExternalHosts = [],
}) {
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url, allowedExternalHosts)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const guard = (event, url) => {
    if (!isAllowedNavigation(url, { devServerOrigin, allowedFileUrls })) event.preventDefault();
  };
  webContents.on('will-navigate', guard);
  webContents.on('will-redirect', guard);
}

module.exports = {
  buildCsp,
  installCspHeader,
  installWindowGuards,
  isAllowedExternalUrl,
  isAllowedNavigation,
};
