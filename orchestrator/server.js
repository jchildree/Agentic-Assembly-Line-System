'use strict';

// Composition root for the Phase 10 web surface. Wires the framework-agnostic
// seams (api-router, stripe-webhook-endpoint) to the real orchestrator modules
// and a Node built-in http server. No express dependency: built-in http gives
// direct control of the RAW request body, which the Stripe webhook signature
// check requires (a re-serialized body fails verification).

const http = require('http');
const path = require('path');

const { createApiRouter } = require('./api-router');
const { createStripeWebhookHandler } = require('./stripe-webhook-endpoint');
const { createJwtAuthenticator } = require('./jwt-verify');
const { createJwksVerifier, createAuth0Authenticator } = require('./auth0-jwks');
const { createServices } = require('./services');
const { createTenantStore } = require('./tenant-store');
const { createStripeAdapter } = require('../adapters/stripe');
const wallet = require('./wallet');
const { createStub } = require('../adapters/stub');
const { executeRun, resumeRun } = require('./index');
const { createStaticWeb, isWebPath } = require('./static-web');
const pkg = require('../package.json');

function stubAdapters() {
  return {
    'input-ai': createStub(),
    'build-ai': createStub(),
    'qa-ai': createStub(),
    'uat-create': createStub(),
  };
}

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

async function buildDeps(env = process.env, { fetchImpl } = {}) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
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
    marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.5,
    walletConfig: {
      marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.5,
      dailyCeilingUsd: Number(env.AAL_DAILY_CEILING_USD) || 0,
    },
    stripeTestPaymentMethod: env.STRIPE_TEST_PM || 'pm_card_visa',
  };

  const services = createServices({
    runsDir,
    config,
    adapters: stubAdapters(),
    stripeAdapter,
    tenantStore,
    runExecutor: executeRun,
    runResumer: resumeRun,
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

  return { apiRouter, webhookHandler, tenantStore };
}

function createServer(deps) {
  return http.createServer((req, res) => {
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
        out = { status: 500, body: { error: 'unhandled', detail: err.message } };
      }
      res.writeHead(out.status, { 'Content-Type': out.contentType || 'application/json', ...CORS });
      if (out.body == null) return res.end();
      if (out.contentType) return res.end(out.body);
      res.end(JSON.stringify(out.body));
    });
  });
}

async function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(await buildDeps(env));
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
