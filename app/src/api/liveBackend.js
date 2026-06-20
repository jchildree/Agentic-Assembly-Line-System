// Live web-surface backend wiring. Binds createBackendClient to the real HTTP
// server (orchestrator/server.js). This is the seam that was tested but never
// consumed by a live component -- here it gets plugged in.
//
// The API base URL is NOT read here: import.meta.env is a Vite/browser-only
// construct that the babel-jest transform (commonjs only, no import-meta syntax
// plugin) cannot parse. The caller (WalletDashboard) reads import.meta.env and
// passes baseUrl in, keeping this module parseable by both Vite and Jest.
//
// Token resolution order (first non-empty wins):
//   1. window.aal.auth.getToken()  -- Electron keychain path (Q12), when wired.
//   2. localStorage 'aal.devJwt'   -- dev path: paste a token from
//      `node scripts/mint-dev-jwt.js <tenant>`.
// Fail closed: getToken returns '' so backendClient throws a clear "non-empty
// JWT" error rather than sending a "Bearer null" header.

import { createBackendClient } from './backendClient';

export const DEV_TOKEN_KEY = 'aal.devJwt';

export function apiBase(env) {
  const base = env && env.VITE_API_BASE;
  return typeof base === 'string' && base.length > 0 ? base : '';
}

export function liveBackendConfigured(env) {
  return apiBase(env).length > 0;
}

export function resolveDevToken({ store, bridge, envToken } = {}) {
  if (bridge && typeof bridge.getToken === 'function') {
    try {
      const t = bridge.getToken();
      if (typeof t === 'string' && t.length > 0) return t;
    } catch { /* fall through to env / dev store */ }
  }
  if (typeof envToken === 'string' && envToken.length > 0) return envToken;
  if (store && typeof store.getItem === 'function') {
    const t = store.getItem(DEV_TOKEN_KEY);
    if (typeof t === 'string' && t.length > 0) return t;
  }
  return '';
}

export function createLiveBackend({ fetch, baseUrl, getToken, store, bridge, envToken } = {}) {
  const f = fetch || (typeof window !== 'undefined' ? window.fetch.bind(window) : undefined);
  const token = getToken || (() => resolveDevToken({
    store: store || (typeof localStorage !== 'undefined' ? localStorage : undefined),
    bridge: bridge || (typeof window !== 'undefined' ? (window.aal && window.aal.auth) : undefined),
    envToken,
  }));
  return createBackendClient({ fetch: f, baseUrl: baseUrl || '', getToken: token });
}
