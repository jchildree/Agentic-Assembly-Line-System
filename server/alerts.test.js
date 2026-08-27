'use strict';
const { checkAndAlertBalance, _resetAlertsForTesting } = require('./alerts');

describe('checkAndAlertBalance', () => {
  beforeEach(() => _resetAlertsForTesting());
  it('does not throw when OPERATOR_SLACK_URL is unset', async () => {
    delete process.env.OPERATOR_SLACK_URL;
    await expect(checkAndAlertBalance('tenant-1', 1.50)).resolves.not.toThrow();
  });

  it('does not alert when balance is above threshold', async () => {
    const calls = [];
    global.fetch = async (url) => { calls.push(url); return { ok: true }; };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await checkAndAlertBalance('tenant-1', 5.00);
    expect(calls).toHaveLength(0);
    delete global.fetch;
    delete process.env.OPERATOR_SLACK_URL;
  });

  it('fires alert when balance is below threshold', async () => {
    const calls = [];
    global.fetch = async (url) => { calls.push(url); return { ok: true }; };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await checkAndAlertBalance('tenant-1', 1.50);
    expect(calls).toHaveLength(1);
    delete global.fetch;
    delete process.env.OPERATOR_SLACK_URL;
  });
});
