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
const { createServices } = require('./services');
const { createTenantStore } = require('./tenant-store');
const { createStripeAdapter } = require('../adapters/stripe');
const wallet = require('./wallet');
const { createStub } = require('../adapters/stub');
const { executeRun, resumeRun } = require('./index');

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

// Pure dispatch: split the raw HTTP request into the webhook edge (raw body +
// signature) vs the JSON api-router. Returns { status, body }. Exported so the
// routing contract is unit-testable without binding a socket.
async function dispatch({ method, path: reqPath, headers = {}, rawBody = '' }, { apiRouter, webhookHandler }) {
  if (method === 'OPTIONS') return { status: 204, body: null };

  if (method === 'POST' && reqPath === '/stripe/webhook') {
    const sig = headers['stripe-signature'] || headers['Stripe-Signature'] || '';
    return webhookHandler(rawBody, sig);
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

function buildDeps(env = process.env) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const tenantStore = createTenantStore(
    env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json')
  );

  const authenticate = createJwtAuthenticator({
    secretOrPublicKey: env.JWT_SECRET || 'dev-insecure-secret',
    algorithms: [env.JWT_ALG || 'HS256'],
  }).authenticate;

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
      res.writeHead(out.status, { 'Content-Type': 'application/json', ...CORS });
      res.end(out.body == null ? '' : JSON.stringify(out.body));
    });
  });
}

function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(buildDeps(env));
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}

if (require.main === module) start();

module.exports = { dispatch, buildDeps, createServer, start };
