// web/app.js - browser bootstrap. Requires lib/format.js, lib/auth.js, lib/api.js loaded first.
(function () {
  var cfg = window.AAL_CONFIG || {};
  var fetchFn = window.fetch.bind(window);

  var auth = window.AALAuth.createAuth({
    config: cfg,
    storage: window.localStorage,
    session: window.sessionStorage,
    fetchFn: fetchFn,
    location: window.location,
    crypto: window.crypto,
  });

  var api = window.AALApi.createApi({
    auth: auth,
    fetchFn: fetchFn,
    apiBase: cfg.apiBase || '',
    onAuthLost: function () { window.location.href = '/web/signup.html?expired=1'; },
  });

  function showAlert(msg, type, linkHref, linkText) {
    var box = document.getElementById('alertBox');
    if (!box) return;
    box.className = 'alert alert-' + (type || 'error');
    box.textContent = msg;
    if (linkHref) {
      box.appendChild(document.createTextNode(' '));
      var a = document.createElement('a');
      a.href = linkHref;
      a.textContent = linkText || 'Continue';
      box.appendChild(a);
    }
  }

  function clearAlert() {
    var box = document.getElementById('alertBox');
    if (box) { box.className = 'hidden'; box.textContent = ''; }
  }

  function showApiError(err) {
    if (err && err.kind === 'funds') return showAlert(err.userMessage(), 'error', '/web/dashboard.html#wallet', 'Go to wallet');
    showAlert(err && err.userMessage ? err.userMessage() : 'Something went wrong.', 'error');
  }

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function bindLogout() {
    var b = document.getElementById('logoutBtn');
    if (b) b.addEventListener('click', function () { auth.logout(); });
  }

  window.AAL = { auth: auth, api: api, fmt: window.AALFormat, showAlert: showAlert, clearAlert: clearAlert, showApiError: showApiError, el: el, bindLogout: bindLogout };
})();
