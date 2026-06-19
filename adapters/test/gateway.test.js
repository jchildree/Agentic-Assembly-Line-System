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

test('scrubSecrets redacts Google AIza keys and api_key= forms', () => {
  expect(scrubSecrets('key=AIzaSyABC123_def-456')).not.toContain('AIzaSyABC123_def-456');
  expect(scrubSecrets('api_key=sk-live-XYZ789')).not.toContain('sk-live-XYZ789');
  expect(scrubSecrets('{"api_key": "rawsecretvalue"}')).not.toContain('rawsecretvalue');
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

// ---- SUB-TASK 3: chatCompletion passthrough + budget resync ----

test('chatCompletion routes through the gateway with the virtual key, no real key', async () => {
  const { litellm, secret } = mockClients();
  litellm.chat = { completions: { create: jest.fn(async () => ({ id: 'cmpl-1' })) } };
  const gw = createGatewayAdapter(litellm, secret);
  const res = await gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [] });
  expect(res.id).toBe('cmpl-1');
  const callArgs = litellm.chat.completions.create.mock.calls[0];
  expect(JSON.stringify(callArgs)).not.toMatch(/sk-real/);
  expect(JSON.stringify(callArgs)).toContain('vk-tenant-a');
  // The adapter must never read the real key for a chat call.
  expect(secret.access).not.toHaveBeenCalled();
});

test('chatCompletion strips a caller-supplied apiKey -- the virtual key always wins', async () => {
  const { litellm, secret } = mockClients();
  litellm.chat = { completions: { create: jest.fn(async () => ({ id: 'cmpl-2' })) } };
  const gw = createGatewayAdapter(litellm, secret);
  await gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [], apiKey: 'sk-real-injected' });
  const sent = litellm.chat.completions.create.mock.calls[0][0];
  expect(sent.apiKey).toBe('vk-tenant-a');
  expect(JSON.stringify(sent)).not.toMatch(/sk-real-injected/);
});

test('chatCompletion surfaces a gateway budget-exceeded refusal', async () => {
  const { litellm, secret } = mockClients();
  litellm.chat = { completions: { create: jest.fn(async () => { const e = new Error('budget exceeded'); e.code = 'budget_exceeded'; throw e; }) } };
  const gw = createGatewayAdapter(litellm, secret);
  await expect(gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [] })).rejects.toThrow(/budget/i);
});

test('resyncBudget pushes balance + buffer to the gateway key', async () => {
  const { litellm, secret } = mockClients();
  litellm.updateKey = jest.fn(async () => ({ ok: true }));
  const gw = createGatewayAdapter(litellm, secret, { bufferUsd: 1 });
  await gw.resyncBudget('vk-tenant-a', 40);
  expect(litellm.updateKey).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'vk-tenant-a', maxBudget: 41 })
  );
});

// ---- SUB-TASK 4: real-key isolation lock ----

test('the only path to a real key is the injected secret client (never .env or return value)', async () => {
  const { litellm } = mockClients();
  const secret = { access: jest.fn(async () => 'sk-real-anthropic') };
  const gw = createGatewayAdapter(litellm, secret);
  const ctx = createTenantContext('tenant-z');
  const out = await gw.mintVirtualKey(ctx, { budgetUsd: 10 });
  expect(JSON.stringify(out)).not.toMatch(/sk-real/);
  // Minting must not touch the real-key path at all.
  expect(secret.access).not.toHaveBeenCalled();
});

test('mintVirtualKey rejects a non-finite or negative budget', async () => {
  const { litellm, secret } = mockClients();
  const gw = createGatewayAdapter(litellm, secret);
  const ctx = createTenantContext('tenant-q');
  await expect(gw.mintVirtualKey(ctx, { budgetUsd: NaN })).rejects.toThrow(/budgetUsd/);
  await expect(gw.mintVirtualKey(ctx, { budgetUsd: -1 })).rejects.toThrow(/budgetUsd/);
});
