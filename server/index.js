'use strict';

const Sentry = require('@sentry/node');
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
  });
}

const http = require('http');
const { createPublicKey } = require('crypto');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');

const path = require('path');
const { exchangeCode, refreshAccessToken } = require('./auth');
const { createStripeAdapter } = require('../adapters/stripe');
const { createStripeWebhookHandler } = require('../orchestrator/stripe-webhook-endpoint');
const { createTokenAuthenticator } = require('../orchestrator/auth');
const { balanceOf } = require('../orchestrator/wallet');
const { listRunsFromDir } = require('./list-runs');
const { createLiteLLMClient, createGatewayAdapter } = require('../adapters/gateway');
const { checkAndAlertBalance } = require('./alerts');

const PORT = process.env.PORT || 3000;
const AUTH0_DOMAIN = process.env.AUTH0_DOMAIN || '';
const AUTH0_CLIENT_ID = process.env.AUTH0_CLIENT_ID || '';
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const BASE_RUNS_DIR = process.env.BASE_RUNS_DIR || './runs';

// Maps Stripe customer ID -> tenant slug. Populated via TENANT_MAP env var
// (JSON string) until DB-backed tenant lookup is implemented.
const TENANT_MAP = JSON.parse(process.env.TENANT_MAP || '{}');

// RS256 public keys fetched from Auth0 JWKS at startup, keyed by kid.
// Key rotation requires a server restart until a refresh path is added.
const jwksKeys = {};

async function loadJwks(domain) {
  const res = await fetch(`https://${domain}/.well-known/jwks.json`);
  if (!res.ok) throw new Error('JWKS fetch failed: ' + res.status);
  const { keys } = await res.json();
  for (const jwk of keys) {
    jwksKeys[jwk.kid] = createPublicKey({ key: jwk, format: 'jwk' });
  }
}

function makeVerifyFn() {
  return function verifyFn(token) {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded) throw new Error('malformed JWT');
    const key = jwksKeys[decoded.header.kid];
    if (!key) throw new Error('unknown kid: ' + decoded.header.kid);
    const claims = jwt.verify(token, key, { algorithms: ['RS256'], audience: AUTH0_CLIENT_ID });
    // Auth0 JWTs use `sub` (e.g. "google-oauth2|123"); downstream auth requires
    // a filesystem-safe tenant_id slug, so synthesize one when absent.
    if (!claims.tenant_id && claims.sub) {
      claims.tenant_id = claims.sub.replace(/[^a-z0-9_-]/gi, '-').replace(/^-+/, '').toLowerCase();
    }
    return claims;
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function send(res, status, body) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', ...CORS });
  res.end(payload);
}

async function main() {
  const gatewayUrl = process.env.GATEWAY_URL || '';
  const gatewayAdapter = gatewayUrl
    ? createGatewayAdapter(createLiteLLMClient(gatewayUrl, process.env.LITELLM_MASTER_KEY || ''))
    : null;
  void gatewayAdapter;

  const auth0Configured = !!(AUTH0_DOMAIN && AUTH0_CLIENT_ID);
  if (auth0Configured) {
    await loadJwks(AUTH0_DOMAIN);
  } else {
    console.warn('[server] AUTH0_DOMAIN/AUTH0_CLIENT_ID not set -- auth routes will return 503');
  }

  const authenticator = auth0Configured
    ? createTokenAuthenticator(makeVerifyFn())
    : { authenticate: () => { throw new Error('Auth0 not configured'); } };

  let webhookHandler = null;
  if (STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET) {
    const whsec = STRIPE_WEBHOOK_SECRET;
    const stripeAdapter = createStripeAdapter(new Stripe(STRIPE_SECRET_KEY), {
      webhookSecret: whsec,
    });
    webhookHandler = createStripeWebhookHandler({
      adapter: stripeAdapter,
      baseRunsDir: BASE_RUNS_DIR,
      resolveTenant: (customerId) => {
        const slug = TENANT_MAP[customerId];
        return slug ? { tenantId: slug } : null;
      },
      wallet: require('../orchestrator/wallet'),
      setTier: (tenant, info) => console.log('tier_update', tenant.tenantId, info.status),
    });
  }

  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const method = req.method;

    try {
      if (method === 'OPTIONS') {
        res.writeHead(204, CORS);
        return res.end();
      }

      if (pathname === '/web/config.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript', ...CORS });
        return res.end('window.AAL_CONFIG = ' + JSON.stringify({
          auth0Domain: process.env.AUTH0_DOMAIN || '',
          auth0ClientId: process.env.AUTH0_CLIENT_ID || '',
          auth0Audience: process.env.AUTH0_AUDIENCE || '',
          apiBase: process.env.APP_BASE_URL || '',
        }) + ';');
      }

      const webRoot = path.join(__dirname, '..', 'web');
      if (pathname.startsWith('/web') && require('fs').existsSync(webRoot)) {
        const filePath = pathname === '/web' || pathname === '/web/'
          ? path.join(webRoot, 'index.html')
          : path.join(webRoot, pathname.slice(5) || 'index.html');
        if (!path.resolve(filePath).startsWith(path.resolve(webRoot) + path.sep)) return send(res, 403, 'forbidden');
        try {
          const data = require('fs').readFileSync(filePath);
          const ext = path.extname(filePath);
          const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon' }[ext] || 'application/octet-stream';
          res.writeHead(200, { 'Content-Type': mime, ...CORS });
          return res.end(data);
        } catch {
          const idx = path.join(webRoot, 'index.html');
          try { const d = require('fs').readFileSync(idx); res.writeHead(200, { 'Content-Type': 'text/html', ...CORS }); return res.end(d); } catch {}
          return send(res, 404, 'not found');
        }
      }

      if (pathname === '/health' && method === 'GET') {
        let gatewayStatus = 'unconfigured';
        if (process.env.GATEWAY_URL) {
          try {
            const ctrl = new AbortController();
            setTimeout(() => ctrl.abort(), 3000);
            const r = await fetch(process.env.GATEWAY_URL + '/health', { method: 'HEAD', signal: ctrl.signal });
            gatewayStatus = r.ok ? 'up' : 'down';
          } catch {
            gatewayStatus = 'down';
          }
        }
        const pkg = require('../package.json');
        return send(res, 200, { ok: true, version: pkg.version, gateway: gatewayStatus });
      }

      if (pathname === '/webhooks/stripe' && method === 'POST') {
        if (!webhookHandler) return send(res, 503, { error: 'webhook not configured' });
        const rawBody = await readBody(req);
        const result = await webhookHandler(rawBody, req.headers['stripe-signature']);
        return send(res, result.status, result.body);
      }

      if (pathname === '/auth/callback' && method === 'POST') {
        const body = await readBody(req).then(buf => {
          try { return JSON.parse(buf.toString() || '{}'); } catch { return {}; }
        });
        const { code, codeVerifier } = body;
        if (!code || !codeVerifier) {
          return send(res, 400, { error: 'code and codeVerifier required' });
        }
        try {
          const tokens = await exchangeCode(code, codeVerifier);
          return send(res, 200, tokens);
        } catch (err) {
          return send(res, 502, { error: 'Auth0 exchange failed: ' + err.message });
        }
      }

      if (pathname === '/auth/refresh' && method === 'POST') {
        const body = await readBody(req).then(buf => {
          try { return JSON.parse(buf.toString() || '{}'); } catch { return {}; }
        });
        const { refreshToken } = body;
        if (!refreshToken) return send(res, 400, { error: 'refreshToken required' });
        try {
          const tokens = await refreshAccessToken(refreshToken);
          return send(res, 200, tokens);
        } catch (err) {
          return send(res, 502, { error: 'Token refresh failed: ' + err.message });
        }
      }

      // All routes below require a valid Auth0 JWT.
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      let tenantContext;
      try {
        ({ tenantContext } = authenticator.authenticate(token));
      } catch (err) {
        return send(res, 401, { error: err.message });
      }

      if (pathname === '/wallet' && method === 'GET') {
        const balanceUsd = balanceOf(BASE_RUNS_DIR, tenantContext);
        const tenantId = (tenantContext.tenantId || tenantContext.sub || 'unknown');
        await checkAndAlertBalance(tenantId, balanceUsd);
        return send(res, 200, { balanceUsd });
      }

      if (pathname === '/wallet/topup' && method === 'POST') {
        const body = await readBody(req).then(buf => {
          try { return JSON.parse(buf.toString() || '{}'); } catch { return {}; }
        });
        const amount = parseFloat(body.amountUsd);
        if (!amount || amount < 10) {
          return send(res, 400, { error: 'Minimum top-up is $10' });
        }
        if (!STRIPE_SECRET_KEY) {
          return send(res, 503, { error: 'Stripe not configured' });
        }
        const stripe = Stripe(STRIPE_SECRET_KEY);
        const tenantId = (tenantContext.tenantId || tenantContext.sub || 'unknown')
          .replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
        const idemKey = 'topup-' + tenantId + '-' + Date.now();
        const appBase = process.env.APP_BASE_URL || 'http://localhost:3000';
        try {
          const session = await stripe.checkout.sessions.create({
            mode: 'payment',
            payment_method_types: ['card'],
            line_items: [{
              price_data: {
                currency: 'usd',
                unit_amount: Math.round(amount * 100),
                product_data: { name: 'AAL Wallet Top-Up' },
              },
              quantity: 1,
            }],
            success_url: appBase + '/topup/success?session_id={CHECKOUT_SESSION_ID}',
            cancel_url: appBase + '/topup/cancel',
            metadata: { kind: 'topup', tenant_id: tenantId, amount_usd: String(amount) },
          }, { idempotencyKey: idemKey });
          return send(res, 200, { ok: true, checkoutUrl: session.url });
        } catch (err) {
          return send(res, 500, { error: err.message });
        }
      }

      if (pathname === '/runs' && method === 'GET') {
        // ponytail: flat runs dir, single-tenant assumption; no per-tenant scoping until schema change
        return send(res, 200, { runs: listRunsFromDir(BASE_RUNS_DIR) });
      }

      if (pathname === '/runs' && method === 'POST') {
        return send(res, 501, { error: 'not yet implemented' });
      }

      const runMatch = pathname.match(/^\/runs\/([^/]+)$/);
      if (runMatch && method === 'GET') {
        const { readSnapshot } = require('../orchestrator/snapshot');
        const snap = readSnapshot(BASE_RUNS_DIR, runMatch[1]);
        if (!snap) return send(res, 404, { error: 'run not found' });
        return send(res, 200, snap);
      }

      const resumeMatch = pathname.match(/^\/runs\/([^/]+)\/resume$/);
      if (resumeMatch && method === 'POST') {
        return send(res, 501, { error: 'not yet implemented' });
      }

      send(res, 404, { error: 'not found' });
    } catch (err) {
      if (process.env.SENTRY_DSN) Sentry.captureException(err);
      console.error('request error', err);
      send(res, 500, { error: 'internal server error' });
    }
  });

  server.listen(PORT, () => console.log('server listening on port ' + PORT));
}

main().catch(err => {
  console.error('startup failed', err);
  process.exit(1);
});
