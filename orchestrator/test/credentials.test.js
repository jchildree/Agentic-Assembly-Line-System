const os = require('os');
const path = require('path');
const fs = require('fs');
const { injectCredential, assertNoVaultPath } = require('../credentials');

beforeEach(() => {
  process.env.GEMINI_API_KEY    = 'test-gemini-key';
  process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
  process.env.OPENAI_API_KEY    = 'test-openai-key';
});
afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

test('injects GEMINI_API_KEY for input-ai', () => {
  const env = {};
  injectCredential('input-ai', env);
  expect(env.GEMINI_API_KEY).toBe('test-gemini-key');
  expect(Object.keys(env)).toHaveLength(1);
});

test('injects ANTHROPIC_API_KEY for build-ai', () => {
  const env = {};
  injectCredential('build-ai', env);
  expect(env.ANTHROPIC_API_KEY).toBe('test-anthropic-key');
});

test('injects OPENAI_API_KEY for qa-ai', () => {
  const env = {};
  injectCredential('qa-ai', env);
  expect(env.OPENAI_API_KEY).toBe('test-openai-key');
});

test('throws when key not set in env', () => {
  delete process.env.GEMINI_API_KEY;
  expect(() => injectCredential('input-ai', {})).toThrow('not set');
});

test('throws for unknown agent', () => {
  expect(() => injectCredential('ghost-ai', {})).toThrow('Unknown agent');
});

test('assertNoVaultPath rejects string containing vault', () => {
  expect(() => assertNoVaultPath('/vault/creds.txt', 'MY_KEY')).toThrow('vault path');
});

test('assertNoVaultPath passes for normal env value', () => {
  expect(() => assertNoVaultPath('sk-ant-abc123', 'ANTHROPIC_API_KEY')).not.toThrow();
});
