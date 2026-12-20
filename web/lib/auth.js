// web/lib/auth.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALAuth = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var TOKEN_KEY = 'aal_tokens';
  var SKEW_MS = 60000;

  function AuthError(message, transient) {
    this.name = 'AuthError';
    this.message = message;
    this.transient = !!transient;
    if (Error.captureStackTrace) Error.captureStackTrace(this, AuthError);
  }
  AuthError.prototype = Object.create(Error.prototype);
  AuthError.prototype.constructor = AuthError;

  function b64url(bytes) {
    return btoa(String.fromCharCode.apply(null, Array.prototype.slice.call(bytes)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function createAuth(deps) {
    var config = deps.config || {};
    var storage = deps.storage;
    var session = deps.session;
    var fetchFn = deps.fetchFn;
    var loc = deps.location;
    var cryptoObj = deps.crypto;
    var now = deps.now || Date.now;
    var apiBase = config.apiBase || '';
    var inflight = null;

    function randomString(n) {
      var bytes = new Uint8Array(n);
      cryptoObj.getRandomValues(bytes);
      return b64url(bytes);
    }

    async function challengeFor(verifier) {
      var digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      return b64url(new Uint8Array(digest));
    }

    function normalizeExpiry(v) {
      var n = Number(v);
      if (!isFinite(n) || n <= 0) return 0;
      return n < 1e11 ? n * 1000 : n;
    }

    function readTokens() {
      var raw = storage.getItem(TOKEN_KEY);
      if (!raw) return null;
      try {
        var t = JSON.parse(raw);
        return t && typeof t.accessToken === 'string' ? t : null;
      } catch (e) { return null; }
    }

    function saveTokens(t) {
      if (!t || typeof t.accessToken !== 'string' || !t.accessToken) {
        throw new AuthError('Sign-in response was malformed.');
      }
      storage.setItem(TOKEN_KEY, JSON.stringify({
        accessToken: t.accessToken,
        refreshToken: t.refreshToken || '',
        expiresAt: normalizeExpiry(t.expiresAt),
      }));
    }

    function clearTokens() { storage.removeItem(TOKEN_KEY); }

    function getAccessToken() {
      var t = readTokens();
      if (!t) return null;
      if (now() > t.expiresAt - SKEW_MS) return null;
      return t.accessToken;
    }

    function hasSession() {
      var t = readTokens();
      return !!(t && (t.refreshToken || now() <= t.expiresAt - SKEW_MS));
    }

    async function startLogin() {
      if (!config.auth0Domain || !config.auth0ClientId) {
        throw new AuthError('Sign-in is not configured on this server.');
      }
      var verifier = randomString(64);
      var challenge = await challengeFor(verifier);
      var state = randomString(16);
      session.setItem('pkce_verifier', verifier);
      session.setItem('pkce_state', state);
      var params = new URLSearchParams({
        response_type: 'code',
        client_id: config.auth0ClientId,
        redirect_uri: loc.origin + '/web/callback.html',
        scope: 'openid profile email offline_access',
        audience: config.auth0Audience || '',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: state,
      });
      loc.href = 'https://' + config.auth0Domain + '/authorize?' + params.toString();
    }

    async function handleCallback(search) {
      var p = new URLSearchParams(search || '');
      if (p.get('error')) throw new AuthError(p.get('error_description') || p.get('error'));
      var code = p.get('code');
      var state = p.get('state');
      var savedState = session.getItem('pkce_state');
      var verifier = session.getItem('pkce_verifier');
      if (!code || !state || state !== savedState || !verifier) {
        throw new AuthError('Sign-in failed: state mismatch. Please try again.');
      }
      session.removeItem('pkce_state');
      session.removeItem('pkce_verifier');
      var res = await fetchFn(apiBase + '/auth/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code, codeVerifier: verifier }),
      });
      if (!res.ok) throw new AuthError('Token exchange failed (' + res.status + ')');
      saveTokens(await res.json());
    }

    function refresh() {
      if (inflight) return inflight;
      var t = readTokens();
      if (!t || !t.refreshToken) {
        clearTokens();
        return Promise.reject(new AuthError('Session expired. Please sign in again.', false));
      }
      inflight = (async function () {
        var res;
        try {
          res = await fetchFn(apiBase + '/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: t.refreshToken }),
          });
        } catch (e) {
          throw new AuthError('Could not reach the sign-in service.', true);
        }
        if (!res.ok) {
          if (res.status >= 500) throw new AuthError('Sign-in service unavailable (' + res.status + ').', true);
          clearTokens();
          throw new AuthError('Session expired. Please sign in again.', false);
        }
        var next = await res.json();
        saveTokens({
          accessToken: next.accessToken,
          refreshToken: next.refreshToken || t.refreshToken,
          expiresAt: next.expiresAt,
        });
      })().finally(function () { inflight = null; });
      return inflight;
    }

    function logout() {
      clearTokens();
      if (config.auth0Domain && config.auth0ClientId) {
        loc.href = 'https://' + config.auth0Domain + '/v2/logout?' + new URLSearchParams({
          client_id: config.auth0ClientId,
          returnTo: loc.origin + '/web/index.html',
        }).toString();
      } else {
        loc.href = '/web/index.html';
      }
    }

    return {
      startLogin: startLogin, handleCallback: handleCallback, refresh: refresh, logout: logout,
      getAccessToken: getAccessToken, hasSession: hasSession, saveTokens: saveTokens, clearTokens: clearTokens,
    };
  }

  return { createAuth: createAuth, AuthError: AuthError };
});
