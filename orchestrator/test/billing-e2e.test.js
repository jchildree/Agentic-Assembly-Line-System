'use strict';

const {
  createBillingHarness,
  createPostgresHarness,
  postWebhook,
  postTopup,
  getWallet,
  healthContract,
  topupPaymentIntentEvent,
  paymentIntentEventForSession,
  WEBHOOK_SECRET,
} = require('./helpers/billing-harness');
const { signStripePayload } = require('./helpers/stripe-signing');

const TENANT = 'tenant-harness';
const CUSTOMER = 'cus_harness_1';
const KEY = 'idem-key-0123456789abcdef';

function suite(name, makeHarness) {
  describe(name, () => {
    let h;

    beforeEach(async () => {
      h = await makeHarness();
    });

    afterEach(async () => {
      await h.cleanup();
    });

    test('P1 flow: POST /wallet/topup -> signed payment_intent.succeeded -> balance, replay credits once', async () => {
      const topup = await postTopup(h, TENANT, { amountUsd: 25, idempotencyKey: KEY });
      expect(topup.status).toBe(200);
      expect(topup.body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//);
      expect(h.stripeClient.sessions).toHaveLength(1);

      const before = await getWallet(h, TENANT);
      expect(before.status).toBe(200);
      expect(before.body.balanceUsd).toBe(0);

      const evt = paymentIntentEventForSession(h.stripeClient.sessions[0]);
      const first = await postWebhook(h, evt);
      const replay = await postWebhook(h, evt);

      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ action: 'credited', tenantId: TENANT, amountMicros: 25000000 });
      expect(replay.status).toBe(200);

      expect(await h.balanceMicros(TENANT)).toBe(25000000);
      const credits = await h.creditRows(TENANT);
      expect(credits).toHaveLength(1);
      expect(credits[0].idem_key).toBe(evt.id);

      const after = await getWallet(h, TENANT);
      expect(after.body.balanceUsd).toBe(25);
    });

    test('a distinct event id for the same payment intent is a separate credit (idempotency is per event)', async () => {
      await h.linkCustomer(CUSTOMER, TENANT);
      await postWebhook(h, topupPaymentIntentEvent({ id: 'evt_a' }));
      await postWebhook(h, topupPaymentIntentEvent({ id: 'evt_a' }));
      await postWebhook(h, topupPaymentIntentEvent({ id: 'evt_b' }));
      expect(await h.balanceMicros(TENANT)).toBe(50000000);
      expect(await h.creditRows(TENANT)).toHaveLength(2);
    });

    test('negative control: checkout.session.completed does not credit', async () => {
      await h.linkCustomer(CUSTOMER, TENANT);
      const evt = {
        id: 'evt_harness_checkout_1',
        object: 'event',
        type: 'checkout.session.completed',
        data: { object: { id: 'cs_harness_x', object: 'checkout.session', customer: CUSTOMER, metadata: { kind: 'topup' } } },
      };
      const res = await postWebhook(h, evt);
      await postWebhook(h, evt);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ action: 'ignored' });
      expect(await h.balanceMicros(TENANT)).toBe(0);
      expect(await h.creditRows(TENANT)).toHaveLength(0);
    });

    test('unknown customer fails closed with 500 and credits nothing', async () => {
      const res = await postWebhook(h, topupPaymentIntentEvent({ object: { customer: 'cus_nobody' } }));
      expect(res.status).toBe(500);
      expect(await h.balanceMicros(TENANT)).toBe(0);
    });

    test('invalid Stripe-Signature is rejected and credits nothing', async () => {
      await h.linkCustomer(CUSTOMER, TENANT);
      const res = await postWebhook(h, topupPaymentIntentEvent(), { signature: 'bad' });
      expect(res.status).toBe(400);
      expect(await h.balanceMicros(TENANT)).toBe(0);
    });

    test('signature computed over a different body is rejected', async () => {
      await h.linkCustomer(CUSTOMER, TENANT);
      const evt = topupPaymentIntentEvent();
      const forged = signStripePayload(JSON.stringify({ ...evt, id: 'evt_tampered' }), WEBHOOK_SECRET);
      const res = await postWebhook(h, evt, { signature: forged });
      expect(res.status).toBe(400);
      expect(await h.balanceMicros(TENANT)).toBe(0);
    });

    test('health contract hook dispatches GET /health', async () => {
      const res = await healthContract(h);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true });
    });
  });
}

suite('billing e2e (file backend)', () => createBillingHarness());

const PG_ENABLED = Boolean(process.env.TEST_DATABASE_URL);
(PG_ENABLED ? describe : describe.skip)('billing e2e (postgres)', () => {
  suite('postgres store', () => createPostgresHarness());
});
