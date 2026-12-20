// web/topup-success.js
// Stripe credit is posted by webhook, so poll the wallet until it rises above the pre-checkout balance.
(function () {
  var A = window.AAL;
  var F = A.fmt;
  var msg = document.getElementById('msg');
  if (!A.auth.hasSession()) {
    msg.textContent = 'Sign in to see your updated balance.';
    A.showAlert('You are signed out.', 'error', '/web/signup.html', 'Sign in');
    return;
  }
  var before = parseFloat(sessionStorage.getItem('aal_balance_before'));
  var attempts = 0;
  var MAX = 12;

  function tick() {
    attempts++;
    A.api.getWallet().then(function (w) {
      var usd = F.walletUsd(w);
      document.getElementById('balance').textContent = F.formatUsd(usd);
      var credited = isFinite(before) ? usd > before : true;
      if (credited) {
        msg.textContent = 'Your balance has been updated.';
        sessionStorage.removeItem('aal_balance_before');
      } else if (attempts < MAX) {
        setTimeout(tick, 2500);
      } else {
        msg.textContent = 'Your payment is processing. The credit usually posts within a minute; refresh the dashboard shortly.';
      }
    }).catch(A.showApiError);
  }
  tick();
})();
