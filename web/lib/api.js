// web/lib/api.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALApi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function kindOf(status) {
    if (status === 0) return 'network';
    if (status === 401) return 'auth';
    if (status === 402) return 'funds';
    if (status === 403) return 'forbidden';
    if (status === 404) return 'notfound';
    if (status === 409) return 'conflict';
    if (status === 429) return 'rate';
    if (status >= 500) return 'server';
    return 'client';
  }

  var MESSAGES = {
    auth: 'Your session has expired. Please sign in again.',
    funds: 'Insufficient balance. Add funds to continue.',
    forbidden: 'You do not have access to that.',
    notfound: 'Not found.',
    conflict: 'That action is not allowed in the current state.',
    rate: 'Too many requests. Wait a moment and try again.',
    server: 'The service had a problem. Try again shortly.',
    network: 'Network error. Check your connection and try again.',
    client: 'The request was rejected.',
  };

  function ApiError(status, message, body) {
    this.name = 'ApiError';
    this.status = status;
    this.message = message || '';
    this.body = body;
    this.kind = kindOf(status);
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;
  ApiError.prototype.userMessage = function () {
    if (this.kind === 'client' && this.message) return this.message;
    return MESSAGES[this.kind] || MESSAGES.client;
  };

  function createApi(deps) {
    var auth = deps.auth;
    var fetchFn = deps.fetchFn;
    var apiBase = deps.apiBase || '';
    var onAuthLost = deps.onAuthLost || function () {};

    async function refreshOrLose() {
      try {
        await auth.refresh();
      } catch (e) {
        if (e && e.transient) throw new ApiError(503, 'Sign-in service unavailable.');
        onAuthLost();
        throw new ApiError(401, 'Session expired.');
      }
      var token = auth.getAccessToken();
      if (!token) { onAuthLost(); throw new ApiError(401, 'Session expired.'); }
      return token;
    }

    async function send(path, opts, token) {
      var headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.body ? { 'Content-Type': 'application/json' } : {});
      try {
        return await fetchFn(apiBase + path, { method: opts.method || 'GET', headers: headers, body: opts.body });
      } catch (e) {
        throw new ApiError(0, 'Network error');
      }
    }

    async function request(path, opts) {
      opts = opts || {};
      var token = auth.getAccessToken() || (await refreshOrLose());
      var res = await send(path, opts, token);
      if (res.status === 401) {
        token = await refreshOrLose();
        res = await send(path, opts, token);
        if (res.status === 401) { onAuthLost(); throw new ApiError(401, 'Session expired.'); }
      }
      var text = '';
      try { text = await res.text(); } catch (e) { text = ''; }
      var body;
      try { body = text ? JSON.parse(text) : {}; } catch (e) { body = {}; }
      if (!res.ok) {
        throw new ApiError(res.status, body && typeof body.error === 'string' ? body.error : '', body);
      }
      return body;
    }

    function post(path, payload) {
      return request(path, { method: 'POST', body: JSON.stringify(payload || {}) });
    }

    return {
      request: request,
      getWallet: function () { return request('/wallet'); },
      topup: function (amountUsd, idempotencyKey) { return post('/wallet/topup', { amountUsd: amountUsd, idempotencyKey: idempotencyKey }); },
      listRuns: async function () {
        var data = await request('/runs');
        if (Array.isArray(data)) return data;
        return data && Array.isArray(data.runs) ? data.runs : [];
      },
      getRun: function (id) { return request('/runs/' + encodeURIComponent(id)); },
      startRun: function (slug, capUsd) { return post('/runs', { slug: slug, capUsd: capUsd }); },
      resumeRun: function (id) { return post('/runs/' + encodeURIComponent(id) + '/resume', {}); },
    };
  }

  return { createApi: createApi, ApiError: ApiError };
});
