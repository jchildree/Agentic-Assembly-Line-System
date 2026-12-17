'use strict';

function defineWalletContract(label, makeHarness, describeFn = describe) {
  describeFn(`wallet contract: ${label}`, () => {
    let h;
    const flags = makeHarness();

    beforeEach(async () => {
      h = makeHarness();
      await h.setup();
    });

    afterEach(async () => {
      await h.teardown();
    });

    const debitOpts = {
      runId: 'run_1',
      idemKey: 'run:run_1:debit',
      providerCostUsd: 1,
      marginMultiplier: 1.5,
      provider: 'claude',
      model: 'claude-test',
      tokensIn: 100,
      tokensOut: 50,
    };

    test('a single credit yields that balance', async () => {
      await h.ensureTenant('acme');
      const bal = await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      expect(bal).toBe(10);
      expect(await h.balance('acme')).toBe(10);
    });

    test('a replayed credit with the same idemKey is not double-credited', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      const bal = await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      expect(bal).toBe(10);
      expect(await h.balance('acme')).toBe(10);
    });

    test('debit applies the margin (cost 1.00 at margin 1.5 -> -1.50)', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_2', idemKey: 'evt_2' });
      const bal = await h.debit('acme', { ...debitOpts });
      expect(bal).toBe(8.5);
      expect(await h.balance('acme')).toBe(8.5);
    });

    (flags.idempotentDebit ? test : test.skip)(
      'a retried debit with the same idemKey charges once',
      async () => {
        await h.ensureTenant('acme');
        await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_3', idemKey: 'evt_3' });
        await h.debit('acme', { ...debitOpts });
        const bal = await h.debit('acme', { ...debitOpts });
        expect(bal).toBe(8.5);
        expect(await h.balance('acme')).toBe(8.5);
      }
    );

    test('hasSufficient compares against the current balance', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_4', idemKey: 'evt_4' });
      expect(await h.hasSufficient('acme', 10)).toBe(true);
      expect(await h.hasSufficient('acme', 10.01)).toBe(false);
    });

    test('tenants do not see each other balances', async () => {
      await h.ensureTenant('acme');
      await h.ensureTenant('globex');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_5', idemKey: 'evt_5' });
      expect(await h.balance('globex')).toBe(0);
    });

    (flags.enforcesOverdraft ? test : test.skip)(
      'debit below the marked-up price is rejected and leaves balance unchanged',
      async () => {
        await h.ensureTenant('acme');
        await h.credit('acme', { amountUsd: 1, stripeRef: 'pi_6', idemKey: 'evt_6' });
        await expect(h.debit('acme', { ...debitOpts })).rejects.toThrow();
        expect(await h.balance('acme')).toBe(1);
      }
    );
  });
}

module.exports = { defineWalletContract };
