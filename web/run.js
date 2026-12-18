// web/run.js
(function () {
  var A = window.AAL;
  var F = A.fmt;
  if (!A.auth.hasSession()) { window.location.href = '/web/signup.html'; return; }
  A.bindLogout();

  var id = new URLSearchParams(window.location.search).get('id');
  if (!F.validRunId(id)) { A.showAlert('Invalid run id.', 'error', '/web/dashboard.html', 'Back to dashboard'); return; }
  document.getElementById('runTitle').textContent = 'Run ' + id;

  var FIELDS = [['State', 'state'], ['Project', 'projectSlug'], ['Cost so far', 'totalUsd'], ['Cost cap', 'capUsd'], ['Updated', 'updatedAt']];
  var timer = null;

  function render(snap) {
    var dl = document.getElementById('runFields');
    dl.textContent = '';
    FIELDS.forEach(function (f) {
      var v = snap[f[1]];
      if (v == null) return;
      if (f[1] === 'totalUsd' || f[1] === 'capUsd') v = F.formatUsd(Number(v), 3);
      dl.appendChild(A.el('dt', f[0]));
      var dd = A.el('dd');
      if (f[1] === 'state') dd.appendChild(A.el('span', String(v), 'status-badge ' + F.stateClass(String(v))));
      else dd.textContent = String(v);
      dl.appendChild(dd);
    });
    document.getElementById('rawSnapshot').textContent = JSON.stringify(snap, null, 2);
    document.getElementById('resumeBtn').classList.toggle('hidden', !F.isResumable(snap.state));
    clearTimeout(timer);
    if (F.isRunning(snap.state)) timer = setTimeout(load, 5000);
  }

  function load() {
    return A.api.getRun(id).then(function (snap) {
      if (snap && snap.found === false) return A.showAlert('Run not found.', 'error', '/web/dashboard.html', 'Back to dashboard');
      render(snap);
    }).catch(function (err) {
      if (err.kind === 'notfound') return A.showAlert('Run not found.', 'error', '/web/dashboard.html', 'Back to dashboard');
      A.showApiError(err);
    });
  }

  document.getElementById('resumeBtn').addEventListener('click', function () {
    A.clearAlert();
    var btn = document.getElementById('resumeBtn');
    btn.disabled = true;
    A.api.resumeRun(id).then(function () {
      A.showAlert('Run resumed.', 'success');
      btn.disabled = false;
      return load();
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  load();
})();
