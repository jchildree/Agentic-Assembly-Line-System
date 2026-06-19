'use strict';

const { scrubSecrets, createGatewayAdapter } = require('../gateway');
const { createTenantContext } = require('../../orchestrator/tenant-scope');

// ---- SUB-TASK 1: pure log scrubber ----

function mockClients() {
  const litellm = {
    minted: [],
    generateKey: jest.fn(async ({ keyAlias, maxBudget }) => {
      litellm.minted.push({ keyAlias, maxBudget });
      return { key: 'vk-' + keyAlias };
    }),
  };
  const secret = {
    access: jest.fn(async (name) => 'sk-real-' + name),
  };
  return { litellm, secret };
}

test('scrubSecrets redacts Authorization headers and sk- keys', () => {
  const line = 'POST /v1/chat Authorization: Bearer sk-live-ABCDEF123 ok';
  const out = scrubSecrets(line);
  expect(out).not.toContain('sk-live-ABCDEF123');
  expect(out).toContain('[REDACTED]');
});

test('scrubSecrets handles a non-string input by returning it unchanged', () => {
  expect(scrubSecrets(undefined)).toBe(undefined);
});

// ---- SUB-TASK 2: createGatewayAdapter + mintVirtualKey ----

test('mintVirtualKey returns only a virtual key and never a real provider key', async () => {
  const { litellm, secret } = mockClients();
  const gw = createGatewayAdapter(litellm, secret);
  const ctx = createTenantContext('tenant-a');
  const result = await gw.mintVirtualKey(ctx, { budgetUsd: 25 });
  expect(result.virtualKey).toBe('vk-tenant-a');
  expect(JSON.stringify(result)).not.toMatch(/sk-real/);
  expect(litellm.generateKey).toHaveBeenCalledWith(
    expect.objectContaining({ keyAlias: 'tenant-a', maxBudget: 25 })
  );
});

test('mintVirtualKey fails closed without a tenant context', async () => {
  const { litellm, secret } = mockClients();
  const gw = createGatewayAdapter(litellm, secret);
  await expect(gw.mintVirtualKey(null, { budgetUsd: 25 })).rejects.toThrow();
});

test('createGatewayAdapter requires both clients', () => {
  expect(() => createGatewayAdapter(null, {})).toThrow(/litellm/i);
  expect(() => createGatewayAdapter({}, null)).toThrow(/secret/i);
});
