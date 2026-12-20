'use strict';

const fs = require('fs');
const path = require('path');

const ROUTE_PREFIX = '/releases/';
const YAML_CACHE = 'no-cache, must-revalidate';
const BINARY_CACHE = 'public, max-age=31536000, immutable';

const CONTENT_TYPES = {
  '.yml': 'text/yaml; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.dmg': 'application/x-apple-diskimage',
  '.zip': 'application/zip',
  '.blockmap': 'application/octet-stream',
};

function extOf(name) {
  return path.extname(name).toLowerCase();
}

function cacheControlFor(name) {
  return extOf(name) === '.yml' ? YAML_CACHE : BINARY_CACHE;
}

function contentTypeFor(name) {
  return CONTENT_TYPES[extOf(name)] || null;
}

function resolveReleasePath(releasesDir, pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(ROUTE_PREFIX)) {
    return { ok: false, status: 404 };
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice(ROUTE_PREFIX.length));
  } catch (_) {
    return { ok: false, status: 400 };
  }
  if (!rel || rel.includes('\0') || rel.includes('/') || rel.includes('\\')) {
    return { ok: false, status: 404 };
  }
  if (rel === '.' || rel === '..') {
    return { ok: false, status: 404 };
  }
  if (!contentTypeFor(rel)) {
    return { ok: false, status: 404 };
  }
  const root = path.resolve(releasesDir);
  const filePath = path.resolve(root, rel);
  if (!filePath.startsWith(root + path.sep)) {
    return { ok: false, status: 404 };
  }
  return { ok: true, filePath, name: rel };
}

function sendJsonError(res, status, allow) {
  const headers = { 'Content-Type': 'application/json' };
  if (allow) headers.Allow = allow;
  res.writeHead(status, headers);
  res.end(JSON.stringify({ error: status === 405 ? 'method not allowed' : 'not found' }));
}

function createReleaseServer({ releasesDir }) {
  async function serve(method, pathname, res) {
    if (method !== 'GET' && method !== 'HEAD') {
      return sendJsonError(res, 405, 'GET, HEAD');
    }
    const r = resolveReleasePath(releasesDir, pathname);
    if (!r.ok) {
      return sendJsonError(res, r.status);
    }
    let st;
    try {
      st = await fs.promises.stat(r.filePath);
    } catch (_) {
      return sendJsonError(res, 404);
    }
    if (!st.isFile()) {
      return sendJsonError(res, 404);
    }
    res.writeHead(200, {
      'Content-Type': contentTypeFor(r.name),
      'Content-Length': st.size,
      'Cache-Control': cacheControlFor(r.name),
    });
    if (method === 'HEAD') {
      return res.end();
    }
    const stream = fs.createReadStream(r.filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
  return { serve };
}

module.exports = { cacheControlFor, contentTypeFor, resolveReleasePath, createReleaseServer, ROUTE_PREFIX, YAML_CACHE, BINARY_CACHE };
