'use strict';

const { dispatch } = require('../server');

function deps() {
  const seen = { webhook: null, api: null };
  return {
    seen,
    apiRouter: async (req) => { seen.api = req; return { status: 200, body: { ok: true } }; },
    webhookHandler: async (rawBody, sig) => { seen.webhook = { rawBody, sig }; return { status: 200, body: { action: 'credited' } }; },
  };
}

test('OPTIONS short-circuits to 204 (CORS preflight)', async () => {
  const d = deps();
  const out = await dispatch({ method: 'OPTIONS', path: '/wallet', headers: {}, rawBody: '' }, d);
  expect(out.status).toBe(204);
  expect(d.seen.api).toBeNull();
});

test('the webhook route passes the RAW body and signature, never JSON-parsed', async () => {
  const d = deps();
  const raw = '{"id":"evt_1","type":"payment_intent.succeeded"}';
  const out = await dispatch(
    { method: 'POST', path: '/stripe/webhook', headers: { 'stripe-signature': 't=1,v1=abc' }, rawBody: raw },
    d
  );
  expect(out.body.action).toBe('credited');
  expect(d.seen.webhook.rawBody).toBe(raw);
  expect(d.seen.webhook.sig).toBe('t=1,v1=abc');
  expect(d.seen.api).toBeNull();
});

test('api routes parse JSON and reach the router', async () => {
  const d = deps();
  const out = await dispatch(
    { method: 'POST', path: '/runs', headers: { authorization: 'Bearer x' }, rawBody: '{"capUsd":5}' },
    d
  );
  expect(out.status).toBe(200);
  expect(d.seen.api.path).toBe('/runs');
  expect(d.seen.api.body).toEqual({ capUsd: 5 });
});

test('a malformed JSON body fails closed with 400 before any service call', async () => {
  const d = deps();
  const out = await dispatch(
    { method: 'POST', path: '/runs', headers: {}, rawBody: '{not json' },
    d
  );
  expect(out.status).toBe(400);
  expect(d.seen.api).toBeNull();
});
