// Q9 web surface backend client. Wraps an INJECTED fetch (tests pass a mock).
// Attaches the JWT bearer on every call; has no concept of a provider key.
// ESM export (browser-safe); babel down-compiles to CommonJS for the tests.

import { assertApiBaseUrl } from './baseUrl';

export function createBackendClient({ fetch, baseUrl, getToken } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  const base = assertApiBaseUrl(baseUrl);
  if (typeof getToken !== 'function') throw new Error('getToken is required');

  async function call(path, { method = 'GET', body } = {}) {
    // Fail closed if getToken yields no usable JWT -- never send a malformed
    // "Bearer null" header that the backend would reject opaquely. (Matches the
    // sibling gatewayClient's hardened token check.)
    const token = getToken();
    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('getToken must return a non-empty JWT string');
    }
    const res = await fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error('backend ' + path + ' failed: ' + res.status);
    return res.json();
  }

  return {
    getWallet: () => call('/wallet'),
    startRun: ({ prompt, capUsd }) => call('/runs', { method: 'POST', body: { prompt, capUsd } }),
    getRun: (runId) => call('/runs/' + encodeURIComponent(runId)),
    resumeRun: (runId) => call('/runs/' + encodeURIComponent(runId) + '/resume', { method: 'POST' }),
    listHistory: () => call('/runs'),
    createTopUp: async ({ amountUsd, idempotencyKey }) => {
      const out = await call('/wallet/topup', {
        method: 'POST',
        body: { amountUsd, idempotencyKey: idempotencyKey || globalThis.crypto.randomUUID().replace(/-/g, '') },
      });
      if (!out || typeof out.url !== 'string' || !/^https:\/\//.test(out.url)) {
        throw new Error('backend /wallet/topup returned no checkout url');
      }
      return out;
    },
  };
}
