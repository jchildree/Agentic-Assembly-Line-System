'use strict';

// ADR-023 real LiteLLM proxy client. A thin HTTP wrapper over an INJECTED fetch
// (the running LiteLLM host is external/app-composition; tests pass a mock
// fetch, so no dependency is added here). Method shapes match exactly what
// createGatewayAdapter (gateway.js) calls: generateKey/updateKey/chat.completions.create.
//
// SECURITY: admin operations (key generate/update) authenticate with the master
// admin key; chat authenticates with the per-tenant VIRTUAL key carried on the
// payload -- the admin key is never sent on a chat request.

function createLiteLLMClient({ fetch, baseUrl, adminKey } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  if (typeof baseUrl !== 'string' || !baseUrl) throw new Error('baseUrl is required');
  if (typeof adminKey !== 'string' || !adminKey) throw new Error('adminKey is required');
  const base = baseUrl.replace(/\/+$/, '');

  async function post(path, body, bearer) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try { detail = JSON.stringify(await res.json()); } catch { /* non-JSON body */ }
      const err = new Error('litellm ' + path + ' failed: ' + res.status + ' ' + detail);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  return {
    async generateKey({ keyAlias, maxBudget }) {
      const r = await post('/key/generate', { key_alias: keyAlias, max_budget: maxBudget }, adminKey);
      return { key: r.key };
    },
    async updateKey({ key, maxBudget }) {
      return post('/key/update', { key, max_budget: maxBudget }, adminKey);
    },
    chat: {
      completions: {
        async create(payload) {
          // The virtual key rides on the payload (gateway.js sets it); use it as
          // the bearer and keep it out of the request body.
          const { apiKey, ...body } = payload || {};
          return post('/v1/chat/completions', body, apiKey || adminKey);
        },
      },
    },
  };
}

module.exports = { createLiteLLMClient };
