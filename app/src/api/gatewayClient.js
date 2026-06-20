// Q12 desktop model client. OpenAI-compatible; endpoint is the operator gateway.
// Holds the short-lived JWT only (injected getToken) -- NO provider key, NO
// virtual key. All provider calls happen server-side behind the gateway.
// ESM export (browser-safe); babel down-compiles to CommonJS for the tests.

export function createGatewayClient({ fetch, gatewayUrl, getToken } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  if (typeof gatewayUrl !== 'string' || !gatewayUrl) throw new Error('gatewayUrl is required');
  if (typeof getToken !== 'function') throw new Error('getToken is required');

  async function chat(payload) {
    // Fail closed if getToken yields no usable JWT -- never send a malformed
    // "Bearer null"/"Bearer [object Object]" header that the gateway would
    // reject opaquely.
    const token = getToken();
    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('getToken must return a non-empty JWT string');
    }
    const res = await fetch(gatewayUrl + '/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('gateway chat failed: ' + res.status);
    return res.json();
  }

  return { chat };
}
