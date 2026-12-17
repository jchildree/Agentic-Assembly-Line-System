'use strict';

const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};
const DEFAULT_MIME = 'application/octet-stream';
const TEXT = 'text/plain; charset=utf-8';

function text(status, body) {
  return { status, body, contentType: TEXT };
}

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || DEFAULT_MIME;
}

function isWebPath(pathname) {
  return pathname === '/web' || pathname.startsWith('/web/');
}

function readFileIfPresent(filePath) {
  try {
    if (!fs.statSync(filePath).isFile()) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

function createStaticWeb({ webRoot }) {
  const root = path.resolve(webRoot);
  const indexPath = path.join(root, 'index.html');

  return function serveWeb(pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice('/web'.length));
    } catch {
      return text(400, 'bad request');
    }
    if (rel === '' || rel === '/') rel = '/index.html';

    const target = path.resolve(root, '.' + rel);
    if (target !== root && !target.startsWith(root + path.sep)) {
      return text(403, 'forbidden');
    }

    const file = readFileIfPresent(target);
    if (file) return { status: 200, body: file, contentType: mimeFor(target) };

    const index = readFileIfPresent(indexPath);
    if (index) return { status: 200, body: index, contentType: MIME['.html'] };

    return text(404, 'not found');
  };
}

module.exports = { createStaticWeb, isWebPath };
