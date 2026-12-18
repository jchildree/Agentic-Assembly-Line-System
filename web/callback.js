// web/callback.js
(function () {
  var A = window.AAL;
  var status = document.getElementById('status');
  A.auth.handleCallback(window.location.search).then(function () {
    window.history.replaceState(null, '', '/web/callback.html');
    window.location.replace('/web/dashboard.html');
  }).catch(function (err) {
    status.textContent = err.message;
    var retry = document.getElementById('retry');
    if (retry) retry.classList.remove('hidden');
  });
})();
