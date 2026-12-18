// web/dashboard.js
(function () {
  var A = window.AAL;
  var F = A.fmt;
  if (!A.auth.hasSession()) { window.location.href = '/web/signup.html'; return; }
  A.bindLogout();

  var currentBalance = null;
  var pollTimer = null;

  function $(id) { return document.getElementById(id); }

  function renderWallet(w) {
    var usd = F.walletUsd(w);
    currentBalance = usd;
    $('balance').textContent = F.formatUsd(usd);
    var left = F.runsRemaining(w);
    $('runsRemaining').textContent = left == null ? '' : 'About ' + left + ' run' + (left === 1 ? '' : 's') + ' remaining';
    var low = $('lowBalance');
    if (F.isLowBalance(usd)) {
      low.textContent = 'Your balance is low. Add funds to keep starting runs.';
      low.classList.remove('hidden');
    } else {
      low.classList.add('hidden');
    }
  }

  function renderRuns(runs) {
    var tbody = $('runsTable');
    tbody.textContent = '';
    if (!runs.length) {
      var tr = A.el('tr');
      var td = A.el('td', 'No runs yet. Start your first run above.');
      td.colSpan = 3;
      td.style.cssText = 'color:var(--muted);text-align:center;';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    runs.forEach(function (r) {
      var row = A.el('tr');
      var idCell = A.el('td');
      idCell.style.cssText = 'font-family:monospace;font-size:11px;';
      if (F.validRunId(r.runId)) {
        var a = A.el('a', r.runId);
        a.href = '/web/run.html?id=' + encodeURIComponent(r.runId);
        idCell.appendChild(a);
      } else {
        idCell.textContent = String(r.runId || '');
      }
      var stCell = A.el('td');
      stCell.appendChild(A.el('span', r.state || 'unknown', 'status-badge ' + F.stateClass(r.state)));
      row.appendChild(idCell);
      row.appendChild(stCell);
      row.appendChild(A.el('td', F.formatUsd(r.totalUsd, 3)));
      tbody.appendChild(row);
    });
  }

  function schedulePoll(runs) {
    clearTimeout(pollTimer);
    if (runs.some(function (r) { return F.isRunning(r.state); })) {
      pollTimer = setTimeout(loadRuns, 10000);
    }
  }

  function loadWallet() {
    return A.api.getWallet().then(renderWallet).catch(A.showApiError);
  }

  function loadRuns() {
    return A.api.listRuns().then(function (runs) {
      renderRuns(runs);
      schedulePoll(runs);
    }).catch(function (err) {
      $('runsTable').textContent = '';
      A.showApiError(err);
    });
  }

  $('topupBtn').addEventListener('click', function () {
    A.clearAlert();
    var parsed = F.parseTopupAmount($('amountInput').value);
    if (!parsed.ok) return A.showAlert(parsed.error, 'error');
    var btn = $('topupBtn');
    btn.disabled = true;
    A.api.topup(parsed.amount, F.newIdempotencyKey(window.crypto)).then(function (res) {
      var url = F.safeCheckoutUrl(res && res.checkoutUrl);
      if (!url) { btn.disabled = false; return A.showAlert('Could not start checkout. Try again.', 'error'); }
      try { sessionStorage.setItem('aal_balance_before', String(currentBalance == null ? 0 : currentBalance)); } catch (e) {}
      window.location.assign(url);
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  $('startRunBtn').addEventListener('click', function () {
    A.clearAlert();
    var parsed = F.parseRunInput($('slugInput').value, $('capInput').value);
    if (!parsed.ok) return A.showAlert(parsed.error, 'error');
    var btn = $('startRunBtn');
    btn.disabled = true;
    A.api.startRun(parsed.slug, parsed.capUsd).then(function (res) {
      if (res && F.validRunId(res.runId)) {
        window.location.href = '/web/run.html?id=' + encodeURIComponent(res.runId);
      } else {
        btn.disabled = false;
        A.showAlert('Run started but no run id was returned. Refresh the list.', 'error');
      }
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  loadWallet();
  loadRuns();
})();
