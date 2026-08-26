const AUTH0_DOMAIN = window.AAL_CONFIG && window.AAL_CONFIG.auth0Domain || '';
const AUTH0_CLIENT_ID = window.AAL_CONFIG && window.AAL_CONFIG.auth0ClientId || '';
const AUTH0_AUDIENCE = window.AAL_CONFIG && window.AAL_CONFIG.auth0Audience || '';
const API_BASE = window.AAL_CONFIG && window.AAL_CONFIG.apiBase || '';

function generateRandom(len) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function sha256(plain) {
  const enc = new TextEncoder().encode(plain);
  const hash = await crypto.subtle.digest('SHA-256', enc);
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function startLogin() {
  const verifier = generateRandom(64);
  const challenge = await sha256(verifier);
  const state = generateRandom(16);
  sessionStorage.setItem('pkce_verifier', verifier);
  sessionStorage.setItem('pkce_state', state);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: AUTH0_CLIENT_ID,
    redirect_uri: window.location.origin + '/web/callback.html',
    scope: 'openid profile email offline_access',
    audience: AUTH0_AUDIENCE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  window.location.href = 'https://' + AUTH0_DOMAIN + '/authorize?' + params.toString();
}

async function exchangeCode(code) {
  const verifier = sessionStorage.getItem('pkce_verifier');
  const res = await fetch(API_BASE + '/auth/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, codeVerifier: verifier }),
  });
  if (!res.ok) throw new Error('Token exchange failed: ' + res.status);
  return res.json();
}

function saveTokens(tokens) {
  localStorage.setItem('aal_access_token', tokens.accessToken);
  localStorage.setItem('aal_refresh_token', tokens.refreshToken || '');
  localStorage.setItem('aal_expires_at', String(tokens.expiresAt));
}

function getAccessToken() {
  const exp = parseInt(localStorage.getItem('aal_expires_at') || '0', 10);
  if (Date.now() > exp - 60000) return null;
  return localStorage.getItem('aal_access_token');
}

function requireAuth() {
  const token = getAccessToken();
  if (!token) { window.location.href = 'signup.html'; return null; }
  return token;
}

async function apiFetch(path, opts) {
  opts = opts || {};
  const token = requireAuth();
  if (!token) return null;
  const res = await fetch(API_BASE + path, Object.assign({}, opts, {
    headers: Object.assign({ 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' }, opts.headers || {}),
  }));
  if (res.status === 401) { window.location.href = 'signup.html'; return null; }
  return res.json();
}
