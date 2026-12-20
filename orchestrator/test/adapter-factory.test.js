'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAdapters, ADAPTER_KEYS } = require('../adapter-factory');
const { createStub } = require('../../adapters/stub');
const { buildDeps } = require('../server');

function errorOf(fn) {
  try {
    fn();
  } catch (err) {
    return err.message;
  }
  return null;
}

describe('createAdapters stub mode', () => {
  test('returns a runAgent-bearing adapter for every key', () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    expect(Object.keys(adapters).sort()).toEqual([...ADAPTER_KEYS].sort());
    for (const key of ADAPTER_KEYS) {
      expect(typeof adapters[key].runAgent).toBe('function');
    }
  });

  test('needs no provider keys', () => {
    expect(errorOf(() => createAdapters({ AAL_ADAPTERS: 'stub' }))).toBeNull();
  });

  test('gives each key its own stub instance', () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    expect(adapters['input-ai']).not.toBe(adapters['build-ai']);
    expect(adapters['qa-ai']).not.toBe(adapters['uat-create']);
  });
});

describe('createAdapters real mode', () => {
  const keys = { GEMINI_API_KEY: 'fake-g', ANTHROPIC_API_KEY: 'fake-a', OPENAI_API_KEY: 'fake-o' };

  test('throws naming every missing provider key when env is empty', () => {
    const message = errorOf(() => createAdapters({}));
    expect(message).toMatch(/GEMINI_API_KEY/);
    expect(message).toMatch(/ANTHROPIC_API_KEY/);
    expect(message).toMatch(/OPENAI_API_KEY/);
  });

  test('names only the key that is actually missing', () => {
    const message = errorOf(() =>
      createAdapters({ GEMINI_API_KEY: 'fake-g', ANTHROPIC_API_KEY: 'fake-a' })
    );
    expect(message).toMatch(/OPENAI_API_KEY/);
    expect(message).not.toMatch(/GEMINI_API_KEY/);
    expect(message).not.toMatch(/ANTHROPIC_API_KEY/);
  });

  test('builds the real adapter modules with fake keys and makes no network call', () => {
    const adapters = createAdapters(keys);
    expect(adapters['input-ai']).toBe(require('../../adapters/gemini'));
    expect(adapters['build-ai']).toBe(require('../../adapters/claude-code'));
    expect(adapters['qa-ai']).toBe(require('../../adapters/qa-ai'));
    expect(adapters['uat-create']).toBe(require('../../adapters/uat-create'));
  });

  test('uat-create needs no key', () => {
    expect(errorOf(() => createAdapters(keys))).toBeNull();
  });

  test('an overridden key bypasses the env check and is used as-is', () => {
    const fake = createStub();
    const adapters = createAdapters(
      { GEMINI_API_KEY: 'fake-g', OPENAI_API_KEY: 'fake-o' },
      { 'build-ai': fake }
    );
    expect(adapters['build-ai']).toBe(fake);
  });

  test('a non-stub AAL_ADAPTERS value still selects real mode', () => {
    expect(errorOf(() => createAdapters({ AAL_ADAPTERS: 'real' }))).toMatch(/GEMINI_API_KEY/);
  });
});

describe('buildDeps adapter wiring', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-factory-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const base = () => ({
    AAL_RUNS_DIR: dir,
    AAL_TENANT_STORE: path.join(dir, 'tenant-store.json'),
    JWT_SECRET: 'adapter-factory-test-secret-0123456789',
  });

  test('throws at startup when real provider keys are missing', async () => {
    await expect(buildDeps(base())).rejects.toThrow(/GEMINI_API_KEY/);
  });

  test('builds in stub mode without provider keys', async () => {
    const deps = await buildDeps({ ...base(), AAL_ADAPTERS: 'stub' });
    expect(typeof deps.apiRouter).toBe('function');
  });

  test('accepts an adapters override and does not require provider keys', async () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    const deps = await buildDeps(base(), { adapters });
    expect(typeof deps.apiRouter).toBe('function');
  });
});
