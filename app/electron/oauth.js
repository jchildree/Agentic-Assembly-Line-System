'use strict';

// Q10/Q12 desktop OAuth (Authorization Code + PKCE, RFC 8252). Runs in the
// Electron MAIN process. The genuinely-external pieces are INJECTED so the flow
// is testable: `openBrowser` (real = shell.openExternal), `awaitRedirect` (real =
// a loopback HTTP server capturing the redirect), `keychain` (real keytar via
// app/electron/keychain.js), and `fetch`. PKCE, the auth URL, token exchange,
// the CSRF state check, and refresh-rotation are pure/here and tested.
//
// SECURITY: PKCE S256 (no client secret on a public desktop client); a random
// state is checked against the redirect to block CSRF; the refresh token is
// stored ONLY in the OS keychain (main process) and the renderer receives only
// a short-lived JWT via the tokenIpc contract.

const crypto = require('crypto');
const { shapeRendererToken } = require('./tokenIpc');

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generatePkce(randomBytes = crypto.randomBytes) {
  const codeVerifier = base64url(randomBytes(32));
  const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

function buildAuthUrl({ authEndpoint, clientId, redirectUri, codeChallenge, scope = 'openid email', state, audience }) {
  const u = new URL(authEndpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', scope);
  u.searchParams.set('code_challenge', codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  if (state) u.searchParams.set('state', state);
  if (audience) u.searchParams.set('audience', audience);
  return u.toString();
}

async function postForm(fetch, url, params, label) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) throw new Error(label + ' failed: ' + res.status);
  return res.json();
}

function exchangeCode({ fetch, tokenEndpoint, clientId, redirectUri, code, codeVerifier }) {
  return postForm(fetch, tokenEndpoint, {
    grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirectUri, code, code_verifier: codeVerifier,
  }, 'token exchange');
}

function refreshAccessToken({ fetch, tokenEndpoint, clientId, refreshToken }) {
  return postForm(fetch, tokenEndpoint, {
    grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken,
  }, 'token refresh');
}

function createOAuthFlow({ fetch, openBrowser, awaitRedirect, keychain, config, now = () => Date.now(), makeState } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  if (typeof openBrowser !== 'function') throw new Error('openBrowser is required (injected)');
  if (typeof awaitRedirect !== 'function') throw new Error('awaitRedirect is required (injected)');
  if (!keychain || typeof keychain.storeRefreshToken !== 'function') throw new Error('keychain is required');
  if (!config || !config.authEndpoint || !config.tokenEndpoint || !config.clientId || !config.redirectUri) {
    throw new Error('config requires authEndpoint, tokenEndpoint, clientId, redirectUri');
  }
  const genState = makeState || (() => base64url(crypto.randomBytes(16)));

  function shape(tokens) {
    // id_token is a signed RS256 JWT with aud=CLIENT_ID; access_token without a
    // registered API audience is opaque and cannot be verified server-side.
    const jwt = config.audience
      ? tokens.access_token
      : (tokens.id_token || tokens.access_token);
    return shapeRendererToken({ jwt, expiresAt: now() + (Number(tokens.expires_in) || 0) * 1000 });
  }

  async function login(account) {
    const { codeVerifier, codeChallenge } = generatePkce();
    const state = genState();
    const url = buildAuthUrl({
      authEndpoint: config.authEndpoint, clientId: config.clientId, redirectUri: config.redirectUri,
      scope: config.scope, codeChallenge, state, audience: config.audience,
    });
    const redirectPromise = awaitRedirect(state);
    redirectPromise.catch(() => {});
    await openBrowser(url);
    const redirect = await redirectPromise;
    if (!redirect || redirect.state !== state) {
      throw new Error('OAuth state mismatch (possible CSRF) -- redirect rejected');
    }
    const tokens = await exchangeCode({
      fetch, tokenEndpoint: config.tokenEndpoint, clientId: config.clientId, redirectUri: config.redirectUri,
      code: redirect.code, codeVerifier,
    });
    if (tokens.refresh_token) await keychain.storeRefreshToken(account, tokens.refresh_token);
    return shape(tokens);
  }

  async function refresh(account) {
    const refreshToken = await keychain.getRefreshToken(account);
    if (!refreshToken) throw new Error('no stored refresh token for ' + account);
    const tokens = await refreshAccessToken({ fetch, tokenEndpoint: config.tokenEndpoint, clientId: config.clientId, refreshToken });
    if (tokens.refresh_token) await keychain.storeRefreshToken(account, tokens.refresh_token); // rotation
    return shape(tokens);
  }

  return { login, refresh };
}

module.exports = { generatePkce, buildAuthUrl, exchangeCode, refreshAccessToken, createOAuthFlow };
