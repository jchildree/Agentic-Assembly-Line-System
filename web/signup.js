// web/signup.js
(function () {
  var A = window.AAL;
  if (A.auth.hasSession()) { window.location.href = '/web/dashboard.html'; return; }
  if (/[?&]expired=1/.test(window.location.search)) {
    A.showAlert('Your session expired. Please sign in again.', 'error');
  }
  document.getElementById('loginBtn').addEventListener('click', function () {
    A.clearAlert();
    A.auth.startLogin().catch(function (err) { A.showAlert(err.message, 'error'); });
  });
})();
