'use strict';

const LOW_BALANCE_THRESHOLD_USD = 2.00;

// one alert per tenant per server process lifetime; resets on restart
const _alerted = new Set();

async function notifyLowBalance(tenantId, balanceUsd) {
  const url = process.env.OPERATOR_SLACK_URL;
  if (!url) return;
  const msg = '[AAL] Low wallet balance: tenant=' + tenantId + ' balance=$' + balanceUsd.toFixed(2);
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: msg }),
    });
  } catch {
    // alert failure must never crash the billing path
  }
}

async function checkAndAlertBalance(tenantId, balanceUsd) {
  if (balanceUsd < LOW_BALANCE_THRESHOLD_USD && !_alerted.has(tenantId)) {
    _alerted.add(tenantId);
    await notifyLowBalance(tenantId, balanceUsd);
  }
}

function _resetAlertsForTesting() { _alerted.clear(); }

module.exports = { checkAndAlertBalance, _resetAlertsForTesting };
