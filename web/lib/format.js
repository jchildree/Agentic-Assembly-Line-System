(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALFormat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var LOW_BALANCE_USD = 1;
  var MIN_TOPUP_USD = 10;
  var MAX_TOPUP_USD = 500;
  var MIN_CAP_USD = 0.1;
  var RUNNING = ['INPUT_RUNNING', 'BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING'];
  var RESUMABLE = ['ABORTED', 'INPUT_COMPLETE', 'BUILD_COMPLETE', 'QA_COMPLETE', 'UAT_PACKAGED'];
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function formatUsd(n, digits) {
    if (typeof n !== 'number' || !isFinite(n)) return '--';
    return '$' + n.toFixed(digits == null ? 2 : digits);
  }

  function walletUsd(w) {
    if (!w || typeof w !== 'object') return null;
    if (typeof w.balanceUsd === 'number') return w.balanceUsd;
    if (typeof w.balanceMicros === 'number') return w.balanceMicros / 1e6;
    return null;
  }

  function runsRemaining(w) {
    var usd = walletUsd(w);
    if (usd == null || !w.avgRunCostUsd || w.avgRunCostUsd <= 0) return null;
    return Math.floor(usd / w.avgRunCostUsd);
  }

  function isLowBalance(usd) {
    return typeof usd === 'number' && usd < LOW_BALANCE_USD;
  }

  function parseTopupAmount(raw) {
    var s = String(raw == null ? '' : raw).trim();
    var n = Number(s);
    if (s === '' || !isFinite(n)) return { ok: false, error: 'Enter a valid amount.' };
    if (n < MIN_TOPUP_USD) return { ok: false, error: 'Minimum top-up is $' + MIN_TOPUP_USD + '.' };
    if (n > MAX_TOPUP_USD) return { ok: false, error: 'Maximum top-up is $' + MAX_TOPUP_USD + '.' };
    return { ok: true, amount: Math.round(n * 100) / 100 };
  }

  function parseRunInput(slug, cap) {
    var s = String(slug || '').trim();
    if (!s) return { ok: false, error: 'Project slug is required.' };
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s)) {
      return { ok: false, error: 'Slug may only contain letters, digits, - and _ (max 64).' };
    }
    var c = Number(cap);
    if (!isFinite(c) || c < MIN_CAP_USD) return { ok: false, error: 'Cap must be at least $0.10.' };
    return { ok: true, slug: s, capUsd: Math.round(c * 100) / 100 };
  }

  function isRunning(state) { return RUNNING.indexOf(state) !== -1; }
  function isResumable(state) { return RESUMABLE.indexOf(state) !== -1; }
  function stateClass(state) {
    return 'status-' + (/^[A-Z_]+$/.test(state || '') ? state : 'unknown');
  }
  function validRunId(id) { return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(String(id || '')); }

  function safeCheckoutUrl(u) {
    try {
      var url = new URL(u);
      var host = url.hostname;
      if (url.protocol !== 'https:') return null;
      if (host !== 'stripe.com' && !/\.stripe\.com$/.test(host)) return null;
      return url.toString();
    } catch (e) { return null; }
  }

  function newIdempotencyKey(cryptoObj) {
    var bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2);
    return out;
  }

  return {
    LOW_BALANCE_USD: LOW_BALANCE_USD, MIN_TOPUP_USD: MIN_TOPUP_USD, MAX_TOPUP_USD: MAX_TOPUP_USD,
    escapeHtml: escapeHtml, formatUsd: formatUsd, walletUsd: walletUsd, runsRemaining: runsRemaining,
    isLowBalance: isLowBalance, parseTopupAmount: parseTopupAmount, parseRunInput: parseRunInput,
    isRunning: isRunning, isResumable: isResumable, stateClass: stateClass, validRunId: validRunId,
    safeCheckoutUrl: safeCheckoutUrl, newIdempotencyKey: newIdempotencyKey,
  };
});
