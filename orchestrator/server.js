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
const { createTenantStore } = require('./tenant-store');
const { createStripeAdapter } = require('../adapters/stripe');
const wallet = require('./wallet');
const { createAdapters } = require('./adapter-factory');
const { executeRun, resumeRun } = require('./index');
const { checkAndAlertBalance } = require('./alerts');
const { createStaticWeb, isWebPath } = require('./static-web');
const auth0Exchange = require('./auth0-exchange');
const { createReleaseServer, ROUTE_PREFIX } = require('./release-static');
const pkg = require('../package.json');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Stripe-Signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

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

async function healthResponse(env, fetchImpl) {
  const gateway = await probeGateway(env.GATEWAY_URL || '', fetchImpl);
  return { status: 200, body: { ok: true, version: pkg.version, gateway } };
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

// Pure dispatch: split the raw HTTP request into the GET edge (health, config,
// static web), the webhook edge (raw body + signature) and the JSON api-router.
// Returns { status, body, contentType? }; a contentType makes createServer write
// the body raw. Exported so the routing contract is unit-testable without a socket.
async function dispatch(
  { method, path: reqPath, headers = {}, rawBody = '' },
  {
    apiRouter,
    webhookHandler,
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
    if (reqPath === '/health') return healthResponse(env, fetchImpl);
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

async function buildAuthenticate(env, fetchImpl) {
  if (env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID) {
    const verifier = createJwksVerifier({
      domain: env.AUTH0_DOMAIN,
      clientId: env.AUTH0_CLIENT_ID,
      fetchImpl,
    });
    await verifier.load();
    return createAuth0Authenticator(verifier).authenticate;
  }
  return createJwtAuthenticator({
    secretOrPublicKey: env.JWT_SECRET || 'dev-insecure-secret',
    algorithms: [env.JWT_ALG || 'HS256'],
  }).authenticate;
}

async function buildDeps(env = process.env, { fetchImpl, adapters } = {}) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const logsDir = env.AAL_LOGS_DIR || 'logs';
  const tenantStore = createTenantStore(
    env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json')
  );

  const authenticate = await buildAuthenticate(env, fetchImpl);

  let stripeAdapter = null;
  if (env.STRIPE_SECRET_KEY) {
    const Stripe = require('stripe');
    stripeAdapter = createStripeAdapter(new Stripe(env.STRIPE_SECRET_KEY), {
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    });
  }

  const config = {
    fleetDefaultRunCost: Number(env.AAL_FLEET_DEFAULT_RUN_COST) || 0.5,
    minTopUpUsd: Number(env.AAL_MIN_TOPUP_USD) || 5,
    defaultCapUsd: Number(env.AAL_DEFAULT_CAP_USD) || 5,
    maxRunCapUsd: Number(env.AAL_MAX_RUN_CAP_USD) || 50,
    marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.15,
    walletConfig: {
      marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.15,
      dailyCeilingUsd: Number(env.AAL_DAILY_CEILING_USD) || 0,
    },
    stripeTestPaymentMethod: env.STRIPE_TEST_PM || 'pm_card_visa',
  };

  const services = createServices({
    runsDir,
    logsDir,
    config,
    adapters: adapters || createAdapters(env),
    stripeAdapter,
    tenantStore,
    runExecutor: executeRun,
    runResumer: resumeRun,
    onBalance: (tenantId, balanceUsd) => {
      checkAndAlertBalance(tenantId, balanceUsd).catch(() => {});
    },
  });

  const apiRouter = createApiRouter({ authenticate, services });

  const webhookHandler = stripeAdapter
    ? createStripeWebhookHandler({
        adapter: stripeAdapter,
        baseRunsDir: runsDir,
        resolveTenant: tenantStore.resolveTenant,
        wallet,
        setTier: tenantStore.setTier,
      })
    : async () => ({ status: 503, body: { error: 'stripe not configured (set STRIPE_SECRET_KEY)' } });

  const releases = createReleaseServer({
    releasesDir: env.RELEASES_DIR || path.resolve(__dirname, '..', 'app', 'dist'),
  });

  return { apiRouter, webhookHandler, tenantStore, releases };
}

function createServer(deps) {
  return http.createServer((req, res) => {
    if (deps.releases && req.url.startsWith(ROUTE_PREFIX)) {
      const relPath = new URL(req.url, 'http://localhost').pathname;
      req.resume();
      deps.releases.serve(req.method, relPath, res).catch((err) => {
        Sentry.captureException(err);
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unhandled' }));
      });
      return;
    }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const url = new URL(req.url, 'http://localhost');
      let out;
      try {
        out = await dispatch(
          { method: req.method, path: url.pathname, headers: req.headers, rawBody },
          deps
        );
      } catch (err) {
        Sentry.captureException(err);
        out = { status: 500, body: { error: 'unhandled', detail: err.message } };
      }
      res.writeHead(out.status, { 'Content-Type': out.contentType || 'application/json', ...CORS });
      if (out.body == null) return res.end();
      if (out.contentType) return res.end(out.body);
      res.end(JSON.stringify(out.body));
    });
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
