'use strict';

const { HttpError } = require('./http-error');

const CORS_BASE = {
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Stripe-Signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '600',
};

function corsHeaders(origin, allowedOrigins) {
  if (origin && allowedOrigins.includes(origin)) {
    return { ...CORS_BASE, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return { Vary: 'Origin' };
}

function securityHeaders({ isProd = false, contentType = 'application/json' } = {}) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
  if (isProd) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (String(contentType).startsWith('application/json')) {
    h['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'";
    h['Cache-Control'] = 'no-store';
  }
  return h;
}

// CF-Connecting-IP / X-Forwarded-For are client-controlled unless the origin is
// only reachable through the proxy, so they are honoured ONLY when configured.
function clientIp(req, trustProxy) {
  const h = req.headers || {};
  if (trustProxy === 'cloudflare' && h['cf-connecting-ip']) return String(h['cf-connecting-ip']);
  if (trustProxy === 'xff' && h['x-forwarded-for']) {
    const parts = String(h['x-forwarded-for']).split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function readBodyLimited(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number((req.headers || {})['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.pause();
      return reject(new HttpError(413, 'request body too large'));
    }
    const chunks = [];
    let total = 0;
    let done = false;
    function onData(c) {
      if (done) return;
      total += c.length;
      if (total > maxBytes) {
        done = true;
        req.off('data', onData);
        req.pause();
        return reject(new HttpError(413, 'request body too large'));
      }
      chunks.push(c);
    }
    req.on('data', onData);
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
    req.on('error', err => { if (!done) { done = true; reject(err); } });
  });
}

module.exports = { corsHeaders, securityHeaders, clientIp, readBodyLimited };
