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
const { createServices } = require('../services');
const { createApiRouter } = require('../api-router');
const { createTenantContext } = require('../tenant-scope');
const { toMicros } = require('../money-math');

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

    describe('run debit idempotency and balance guard', () => {
      let executor;
      let handle;
      let n;
      const ctx = () => createTenantContext(TENANT);
      const fund = (usd, key = 'seed') =>
        h.store.ledger.creditWallet(ctx(), { amountMicros: toMicros(usd), stripeRef: null, idemKey: key });
      const debitArgs = (runId, usd, extra = {}) => ({
        idemKey: runId + ':build-ai:1',
        provider: 'p',
        model: 'm',
        tokensIn: 1,
        tokensOut: 1,
        providerCostMicros: toMicros(usd),
        marginMultiplier: 1,
        runId,
        ...extra,
      });
      const debitRows = async () => (await h.store.ledger.readTenantRows(ctx())).filter(r => r.kind === 'debit');

      beforeEach(() => {
        n = 0;
        executor = jest.fn(async () => ({}));
        const services = createServices({
          runsDir: h.runsDir,
          store: h.store,
          config: { runStartFeeUsd: 1, walletConfig: { marginMultiplier: 1.15 } },
          runExecutor: executor,
          idGen: () => 'run-e2-' + (++n),
        });
        handle = createApiRouter({
          authenticate: async () => ({ tenantContext: ctx() }),
          services,
        });
      });

      test('case 2: the same debit key applied twice reduces the balance once and writes one row', async () => {
        await fund(10);
        const first = await h.store.ledger.debitWallet(ctx(), debitArgs('run-replay', 2));
        const replay = await h.store.ledger.debitWallet(ctx(), debitArgs('run-replay', 2));
        expect(first.replayed).toBe(false);
        expect(replay.replayed).toBe(true);
        expect(await h.balanceMicros(TENANT)).toBe(toMicros(8));
        expect((await debitRows()).filter(r => r.run_id === 'run-replay')).toHaveLength(1);
      });

      test('a replay after the balance was drained still succeeds and writes nothing', async () => {
        await fund(5);
        await h.store.ledger.debitWallet(ctx(), debitArgs('run-drain', 5));
        const replay = await h.store.ledger.debitWallet(ctx(), debitArgs('run-drain', 5));
        expect(replay.replayed).toBe(true);
        expect(await h.balanceMicros(TENANT)).toBe(0);
        expect(await debitRows()).toHaveLength(1);
      });

      test('different phases of the same run are separate debits', async () => {
        await fund(10);
        await h.store.ledger.debitWallet(ctx(), debitArgs('run-p', 1, { idemKey: 'run-p:input-ai:1' }));
        await h.store.ledger.debitWallet(ctx(), debitArgs('run-p', 1, { idemKey: 'run-p:build-ai:1' }));
        expect(await h.balanceMicros(TENANT)).toBe(toMicros(8));
      });

      test('case 3 (hold): POST /runs below the cap answers a generic 402, no row, no executor', async () => {
        await fund(0.5);
        const out = await handle({ method: 'POST', path: '/runs', headers: {}, body: { prompt: 'x', capUsd: 5 } });
        expect(out.status).toBe(402);
        expect(JSON.stringify(out.body)).not.toMatch(/[0-9]/);
        expect(await h.balanceMicros(TENANT)).toBe(toMicros(0.5));
        expect(await debitRows()).toHaveLength(0);
        expect(executor).not.toHaveBeenCalled();
      });

      test('funded POST /runs debits the marked-up start fee once and starts the executor', async () => {
        await fund(10);
        const out = await handle({ method: 'POST', path: '/runs', headers: {}, body: { prompt: 'x', capUsd: 5 } });
        expect(out.status).toBe(200);
        expect(out.body.runId).toBe('run-e2-1');
        expect(await h.balanceMicros(TENANT)).toBe(toMicros(10) - toMicros(1.15));
        const rows = await debitRows();
        expect(rows).toHaveLength(1);
        expect(rows[0].idem_key).toBe('run-e2-1:run-start:1');
        expect(executor).toHaveBeenCalledTimes(1);
      });

      test('runStartFeeUsd of 0 (AAL_RUN_START_FEE_USD=0) writes no start debit', async () => {
        const services = createServices({
          runsDir: h.runsDir,
          store: h.store,
          config: { runStartFeeUsd: 0 },
          runExecutor: executor,
          idGen: () => 'run-free',
        });
        await fund(10);
        await services.startRun(ctx(), { prompt: 'x', capUsd: 5 });
        expect(await h.balanceMicros(TENANT)).toBe(toMicros(10));
        expect(await debitRows()).toHaveLength(0);
      });

      if (name.includes('postgres')) {
        test('postgres: an over-balance debit throws, writes no row; the HTTP layer answers a generic 402', async () => {
          await fund(0.3);
          let caught = null;
          try {
            await h.store.ledger.debitWallet(ctx(), debitArgs('run-over', 1));
          } catch (err) {
            caught = err;
          }
          expect(caught && caught.code).toBe('INSUFFICIENT_BALANCE');
          const out = await handle({ method: 'POST', path: '/runs', headers: {}, body: { prompt: 'x', capUsd: 0.1 } });
          expect(out.status).toBe(402);
          expect(JSON.stringify(out.body)).toBe('{"error":"insufficient balance"}');
          expect(await h.balanceMicros(TENANT)).toBe(toMicros(0.3));
          expect(await debitRows()).toHaveLength(0);
          expect(executor).not.toHaveBeenCalled();
        });
      } else {
        test('file backend: no overdraft check by design (documented), debit is still idempotent', async () => {
          await fund(0.3);
          await h.store.ledger.debitWallet(ctx(), debitArgs('run-over', 1));
          expect(await h.balanceMicros(TENANT)).toBe(toMicros(0.3) - toMicros(1));
          await h.store.ledger.debitWallet(ctx(), debitArgs('run-over', 1));
          expect(await debitRows()).toHaveLength(1);
        });
      }
    });
  });
}

suite('billing e2e (file backend)', () => createBillingHarness());

const PG_ENABLED = Boolean(process.env.TEST_DATABASE_URL);
(PG_ENABLED ? describe : describe.skip)('billing e2e (postgres)', () => {
  suite('postgres store', () => createPostgresHarness());
});
