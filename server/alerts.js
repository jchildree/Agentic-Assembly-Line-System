'use strict';

const LOW_BALANCE_THRESHOLD_USD = 2.00;

// one alert per tenant per server process lifetime; resets on restart
const ALERT_COOLDOWN_MS = 60 * 60 * 1000;
const _alertedAt = new Map();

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
  if (balanceUsd >= LOW_BALANCE_THRESHOLD_USD) {
    _alertedAt.delete(tenantId);
    return;
  }
  const last = _alertedAt.get(tenantId);
  if (!last || Date.now() - last > ALERT_COOLDOWN_MS) {
    _alertedAt.set(tenantId, Date.now());
    await notifyLowBalance(tenantId, balanceUsd);
  }
}

function _resetAlertsForTesting() { _alertedAt.clear(); }

module.exports = { checkAndAlertBalance, _resetAlertsForTesting };
