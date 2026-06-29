'use strict';

// Gateway wire proof -- proves the LiteLLM gateway seam works against a live
// LiteLLM instance (ADR-023, ADR-024, ADR-025). Skipped when LITELLM_URL is absent.
// Run with: LITELLM_URL=http://localhost:4000 LITELLM_ADMIN_KEY=sk-admin npx jest adapters/test/gateway.integration.test.js

const { createLiteLLMClient } = require('../litellm-client');
const { createGatewayAdapter } = require('../gateway');
const { createTenantContext } = require('../../orchestrator/tenant-scope');

const LITELLM_URL = process.env.LITELLM_URL;
const LITELLM_ADMIN_KEY = process.env.LITELLM_ADMIN_KEY;

const SKIP = !LITELLM_URL || !LITELLM_ADMIN_KEY;

(SKIP ? describe.skip : describe)('Gateway wire proof (requires live LiteLLM -- set LITELLM_URL + LITELLM_ADMIN_KEY)', () => {
  function buildGateway() {
    const litellmClient = createLiteLLMClient({
      fetch: globalThis.fetch || require('node-fetch'),
      baseUrl: LITELLM_URL,
      adminKey: LITELLM_ADMIN_KEY,
    });
    return createGatewayAdapter(litellmClient);
  }

  test('mintVirtualKey returns a non-empty virtual key that is not the admin key', async () => {
    const gw = buildGateway();
    const ctx = createTenantContext('wire-proof-tenant');
    const { virtualKey } = await gw.mintVirtualKey(ctx, { budgetUsd: 1 });

    expect(typeof virtualKey).toBe('string');
    expect(virtualKey.length).toBeGreaterThan(0);
    expect(virtualKey).not.toBe(LITELLM_ADMIN_KEY);

    console.log(`Wire proof: virtualKey starts with "${virtualKey.slice(0, 8)}..." (not the admin key)`);
  }, 30_000);

  test('chatCompletion routes through the virtual key and returns a real response (C10-01)', async () => {
    const gw = buildGateway();
    const ctx = createTenantContext('wire-proof-chat');
    const { virtualKey } = await gw.mintVirtualKey(ctx, { budgetUsd: 1 });

    const res = await gw.chatCompletion(virtualKey, {
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Reply with exactly the word: pong' }],
    });

    expect(res).toBeDefined();
    const text = res.choices?.[0]?.message?.content || '';
    expect(text.length).toBeGreaterThan(0);

    // C10-01: real provider key must not appear in any response field.
    const responseStr = JSON.stringify(res);
    expect(responseStr).not.toMatch(/sk-[A-Za-z0-9]/);

    console.log(`Wire proof: chat response "${text.trim()}" via virtual key (real key never exposed)`);
  }, 60_000);
});
