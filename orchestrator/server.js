'use strict';

// Composition root for the Phase 10 web surface. Wires the framework-agnostic
// seams (api-router, stripe-webhook-endpoint) to the real orchestrator modules
// and a Node built-in http server. No express dependency: built-in http gives
// direct control of the RAW request body, which the Stripe webhook signature
// check requires (a re-serialized body fails verification).

const http = require('http');
const path = require('path');

const Sentry = require('@sentry/node');
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
  });
}

const { createApiRouter } = require('./api-router');
const { createStripeWebhookHandler } = require('./stripe-webhook-endpoint');
const { createJwtAuthenticator } = require('./jwt-verify');
const { createJwksVerifier, createAuth0Authenticator } = require('./auth0-jwks');
const { createServices } = require('./services');
const { createStore } = require('./storage');
const { createStripeAdapter } = require('../adapters/stripe');
const { createAdapters } = require('./adapter-factory');
const { executeRun, resumeRun } = require('./index');
const { checkAndAlertBalance } = require('./alerts');
const { createStaticWeb, isWebPath } = require('./static-web');
const auth0Exchange = require('./auth0-exchange');
const { createReleaseServer, ROUTE_PREFIX } = require('./release-static');
const { resolveSecurityConfig } = require('./security/config');
const { createRateLimiter } = require('./security/rate-limit');
const { corsHeaders, securityHeaders, clientIp, readBodyLimited } = require('./security/http-guards');
const { probeDb, buildHealthResult } = require('./health');
const pkg = require('../package.json');

const WEB_ROOT = path.join(__dirname, '..', 'web');
const GATEWAY_PROBE_TIMEOUT_MS = 3000;

async function probeGateway(gatewayUrl, fetchImpl) {
  if (!gatewayUrl) return 'unconfigured';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GATEWAY_PROBE_TIMEOUT_MS);
  try {
    const r = await fetchImpl(gatewayUrl + '/health', { method: 'HEAD', signal: ctrl.signal });
    return r.ok ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

async function healthResponse(env, fetchImpl, store) {
  const [gateway, db] = await Promise.all([
    probeGateway(env.GATEWAY_URL || '', fetchImpl),
    probeDb(store),
  ]);
  return buildHealthResult({ version: pkg.version, gateway, db });
}

function webConfigResponse(env) {
  const cfg = {
    auth0Domain: env.AUTH0_DOMAIN || '',
    auth0ClientId: env.AUTH0_CLIENT_ID || '',
    auth0Audience: env.AUTH0_AUDIENCE || '',
    apiBase: env.APP_BASE_URL || '',
  };
  return {
    status: 200,
    body: 'window.AAL_CONFIG = ' + JSON.stringify(cfg) + ';',
    contentType: 'application/javascript; charset=utf-8',
  };
}

const defaultStaticWeb = createStaticWeb({ webRoot: WEB_ROOT });

async function authRoute(reqPath, body, { auth, env }) {
  const isCallback = reqPath === '/auth/callback';
  const fields = body && typeof body === 'object' ? body : {};
  const valid = isCallback
    ? Boolean(fields.code && fields.codeVerifier)
    : Boolean(fields.refreshToken);
  if (!valid) {
    return {
      status: 400,
      body: { error: isCallback ? 'code and codeVerifier are required' : 'refreshToken is required' },
    };
  }
  if (!auth.isAuth0Configured(env)) {
    return { status: 503, body: { error: 'auth not configured' } };
  }
  try {
    const tokens = isCallback
      ? await auth.exchangeCode(fields.code, fields.codeVerifier, env)
      : await auth.refreshAccessToken(fields.refreshToken, env);
    return { status: 200, body: tokens };
  } catch (err) {
    console.error('[auth] upstream token request failed', err && err.code);
    return { status: 502, body: { error: 'Auth0 exchange failed' } };
  }
}

const TOPUP_PAGES = {
  '/topup/success': '/web/topup-success.html',
  '/topup/cancel': '/web/topup-cancel.html',
};

// Pure dispatch: split the raw HTTP request into the GET edge (health, config,
// static web), the webhook edge (raw body + signature) and the JSON api-router.
// Returns { status, body, contentType? }; a contentType makes createServer write
// the body raw. Exported so the routing contract is unit-testable without a socket.
async function dispatch(
  { method, path: reqPath, headers = {}, rawBody = '' },
  {
    apiRouter,
    webhookHandler,
    store,
    staticWeb = defaultStaticWeb,
    env = process.env,
    fetchImpl = globalThis.fetch,
    auth = auth0Exchange,
  }
) {
  if (method === 'OPTIONS') return { status: 204, body: null };

  if (method === 'POST' && reqPath === '/stripe/webhook') {
    const sig = headers['stripe-signature'] || headers['Stripe-Signature'] || '';
    return webhookHandler(rawBody, sig);
  }

  if (method === 'GET') {
    if (TOPUP_PAGES[reqPath]) return staticWeb(TOPUP_PAGES[reqPath]);
    if (reqPath === '/health') return healthResponse(env, fetchImpl, store);
    if (reqPath === '/web/config.js') return webConfigResponse(env);
    if (isWebPath(reqPath)) return staticWeb(reqPath);
  }

  let body = {};
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch (err) {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
  }
  if (method === 'POST' && (reqPath === '/auth/callback' || reqPath === '/auth/refresh')) {
    return authRoute(reqPath, body, { auth, env });
  }

  return apiRouter({ method, path: reqPath, headers, body });
}

async function buildAuthenticate(security, fetchImpl) {
  if (security.jwt.mode === 'auth0') {
    const verifier = createJwksVerifier({
      domain: security.jwt.domain,
      audience: security.jwt.audience,
      fetchImpl,
    });
    await verifier.load();
    return createAuth0Authenticator(verifier).authenticate;
  }
  return createJwtAuthenticator({
    secretOrPublicKey: security.jwt.secret,
    algorithms: [security.jwt.alg],
  }).authenticate;
}

function resolveReturnBase(env) {
  const base = String(env.APP_BASE_URL || 'https://api.greensidegaming.org').replace(/\/+$/, '');
  let u;
  try { u = new URL(base); } catch { throw new Error('APP_BASE_URL is not a valid URL'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) {
    throw new Error('APP_BASE_URL must be https (http only for localhost)');
  }
  return base;
}

async function buildDeps(env = process.env, { fetchImpl, adapters, stripeClient } = {}) {
  const security = resolveSecurityConfig(env);
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const logsDir = env.AAL_LOGS_DIR || 'logs';

  const authenticate = await buildAuthenticate(security, fetchImpl);

  const store = await createStore({
    env,
    runsDir,
    tenantStorePath: env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json'),
  });

  let stripeAdapter = null;
  if (env.STRIPE_SECRET_KEY || stripeClient) {
    const Stripe = require('stripe');
    stripeAdapter = createStripeAdapter(stripeClient || new Stripe(env.STRIPE_SECRET_KEY), {
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    });
  }

  const config = {
    fleetDefaultRunCost: Number(env.AAL_FLEET_DEFAULT_RUN_COST) || 0.5,
    minTopUpUsd: Number(env.AAL_MIN_TOPUP_USD) || 5,
    maxTopUpUsd: security.maxTopUpUsd,
    defaultCapUsd: Number(env.AAL_DEFAULT_CAP_USD) || 5,
    maxRunCapUsd: Number(env.AAL_MAX_RUN_CAP_USD) || 50,
    marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.15,
    runStartFeeUsd: env.AAL_RUN_START_FEE_USD === undefined || env.AAL_RUN_START_FEE_USD === '' || !(Number(env.AAL_RUN_START_FEE_USD) >= 0)
      ? 0.5
      : Number(env.AAL_RUN_START_FEE_USD),
    walletConfig: {
      marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.15,
      dailyCeilingUsd: Number(env.AAL_DAILY_CEILING_USD) || 0,
    },
    returnBaseUrl: resolveReturnBase(env),
  };

  const services = createServices({
    runsDir,
    logsDir,
    config,
    adapters: adapters || createAdapters(env),
    stripeAdapter,
    store,
    runExecutor: executeRun,
    runResumer: resumeRun,
    onBalance: (tenantId, balanceUsd) => {
      checkAndAlertBalance(tenantId, balanceUsd).catch(() => {});
    },
  });

  const apiRouter = createApiRouter({ authenticate, services });

  const webhookHandler = stripeAdapter
    ? createStripeWebhookHandler({ adapter: stripeAdapter, store })
    : async () => ({ status: 503, body: { error: 'stripe not configured (set STRIPE_SECRET_KEY)' } });

  const releases = createReleaseServer({
    releasesDir: env.RELEASES_DIR || path.resolve(__dirname, '..', 'app', 'dist'),
  });

  return { apiRouter, webhookHandler, store, releases, security };
}

const RATE_EXEMPT = new Set(['/stripe/webhook', '/health']);

function createServer(deps, security = deps.security || resolveSecurityConfig({})) {
  const routeLimiters = new Map(
    Object.entries(security.rateLimits).map(([p, c]) => [p, createRateLimiter(c)])
  );
  const globalLimiter = createRateLimiter({ limit: security.globalRatePerMin, windowMs: 60000 });

  return http.createServer(async (req, res) => {
    if (deps.releases && req.url.startsWith(ROUTE_PREFIX)) {
      const relPath = new URL(req.url, 'http://localhost').pathname;
      req.resume();
      deps.releases.serve(req.method, relPath, res).catch((err) => {
        Sentry.captureException(err);
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal' }));
      });
      return;
    }

    const origin = req.headers.origin;
    const url = new URL(req.url, 'http://localhost');

    function send(status, body, extra = {}) {
      const isRaw = typeof body === 'string' || Buffer.isBuffer(body);
      const headers = { 'Content-Type': 'application/json', ...extra };
      res.writeHead(status, {
        ...securityHeaders({ isProd: security.isProd, contentType: headers['Content-Type'] }),
        ...corsHeaders(origin, security.allowedOrigins),
        ...headers,
      });
      if (body == null) return res.end();
      res.end(isRaw ? body : JSON.stringify(body));
    }

    if (req.method !== 'OPTIONS' && !RATE_EXEMPT.has(url.pathname)) {
      const ip = clientIp(req, security.trustProxy);
      const route = routeLimiters.get(url.pathname);
      const verdict = route ? route.check(ip) : { allowed: true };
      const g = verdict.allowed ? globalLimiter.check(ip) : verdict;
      if (!g.allowed) {
        req.resume();
        return send(429, { error: 'too many requests' }, { 'Retry-After': String(g.retryAfterSec) });
      }
    }

    let rawBody;
    try {
      rawBody = await readBodyLimited(req, security.maxBodyBytes);
    } catch (err) {
      const status = err && err.status === 413 ? 413 : 400;
      return send(status, { error: status === 413 ? 'request body too large' : 'bad request' }, { Connection: 'close' });
    }

    let out;
    try {
      out = await dispatch(
        { method: req.method, path: url.pathname, headers: req.headers, rawBody },
        deps
      );
    } catch (err) {
      Sentry.captureException(err);
      console.error('[AAL] unhandled:', err);
      out = { status: 500, body: { error: 'internal' } };
    }
    const extra = { ...(out.headers || {}) };
    if (out.contentType) extra['Content-Type'] = out.contentType;
    send(out.status, out.body, extra);
  });
}

async function start(env = process.env, overrides = {}) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(await buildDeps(env, overrides));
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}

if (require.main === module) {
  start().catch(err => {
    console.error('[AAL] startup failed: ' + err.message);
    process.exit(1);
  });
}

module.exports = { dispatch, buildDeps, createServer, start };
