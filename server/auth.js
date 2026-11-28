'use strict';
const { Issuer } = require('openid-client');

let _client = null;

function expiresIn(tokens) {
  if (!tokens.expires_in) console.warn('[auth] expires_in missing from Auth0 response, defaulting to 3600s');
  return tokens.expires_in || 3600;
}

async function getClient() {
  if (_client) return _client;
  const issuer = await Issuer.discover('https://' + process.env.AUTH0_DOMAIN + '/');
  _client = new issuer.Client({
    client_id: process.env.AUTH0_CLIENT_ID,
    client_secret: process.env.AUTH0_CLIENT_SECRET,
    redirect_uris: [(process.env.APP_BASE_URL || 'http://localhost:3000') + '/auth/callback'],
    response_types: ['code'],
    token_endpoint_auth_method: 'client_secret_post',
  });
  return _client;
}

async function exchangeCode(code, codeVerifier) {
  const client = await getClient();
  const tokens = await client.callback(
    (process.env.APP_BASE_URL || 'http://localhost:3000') + '/auth/callback',
    { code },
    { code_verifier: codeVerifier }
  );
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + expiresIn(tokens) * 1000,
  };
}

async function refreshAccessToken(refreshToken) {
  const client = await getClient();
  const tokens = await client.refresh(refreshToken);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || refreshToken,
    expiresAt: Date.now() + expiresIn(tokens) * 1000,
  };
}

module.exports = { exchangeCode, refreshAccessToken };
