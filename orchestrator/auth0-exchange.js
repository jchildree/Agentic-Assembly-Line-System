'use strict';

const DEFAULT_APP_BASE_URL = 'http://localhost:3000';
const DEFAULT_EXPIRES_IN = 3600;

const configCache = new Map();

function loadOpenIdClient() {
  return require('openid-client');
}

function isAuth0Configured(env) {
  return Boolean(env && env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET);
}

function redirectUriFor(env) {
  return (env.APP_BASE_URL || DEFAULT_APP_BASE_URL) + '/auth/callback';
}

function expiresAtFrom(tokens) {
  let expiresIn = tokens.expires_in;
  if (!expiresIn) {
    console.warn('[auth] expires_in missing from Auth0 response, defaulting to 3600s');
    expiresIn = DEFAULT_EXPIRES_IN;
  }
  return Date.now() + expiresIn * 1000;
}

function getConfig(env, oidc) {
  const key = env.AUTH0_DOMAIN + '|' + env.AUTH0_CLIENT_ID;
  if (!configCache.has(key)) {
    const pending = oidc.discovery(
      new URL('https://' + env.AUTH0_DOMAIN + '/'),
      env.AUTH0_CLIENT_ID,
      env.AUTH0_CLIENT_SECRET,
      oidc.ClientSecretPost(env.AUTH0_CLIENT_SECRET)
    );
    configCache.set(key, pending);
    pending.catch(() => configCache.delete(key));
  }
  return configCache.get(key);
}

async function exchangeCode(code, codeVerifier, env = process.env, oidc = loadOpenIdClient()) {
  const config = await getConfig(env, oidc);
  const currentUrl = new URL(redirectUriFor(env));
  currentUrl.searchParams.set('code', code);
  const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: codeVerifier,
  });
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: expiresAtFrom(tokens),
  };
}

async function refreshAccessToken(refreshToken, env = process.env, oidc = loadOpenIdClient()) {
  const config = await getConfig(env, oidc);
  const tokens = await oidc.refreshTokenGrant(config, refreshToken);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || refreshToken,
    expiresAt: expiresAtFrom(tokens),
  };
}

function clearConfigCache() {
  configCache.clear();
}

module.exports = { exchangeCode, refreshAccessToken, isAuth0Configured, clearConfigCache };
