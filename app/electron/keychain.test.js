const { createKeychain } = require('./keychain');

function mockKeytar() {
  const store = new Map();
  return {
    store,
    setPassword: jest.fn(async (svc, acct, val) => { store.set(svc + ':' + acct, val); }),
    getPassword: jest.fn(async (svc, acct) => store.has(svc + ':' + acct) ? store.get(svc + ':' + acct) : null),
    deletePassword: jest.fn(async (svc, acct) => store.delete(svc + ':' + acct)),
  };
}

test('stores, reads, and clears a refresh token', async () => {
  const keytar = mockKeytar();
  const kc = createKeychain(keytar, { service: 'ourobores' });
  await kc.storeRefreshToken('tenant-a', 'rt-123');
  expect(await kc.getRefreshToken('tenant-a')).toBe('rt-123');
  await kc.clearRefreshToken('tenant-a');
  expect(await kc.getRefreshToken('tenant-a')).toBe(null);
});

test('createKeychain requires an injected keytar-shaped client', () => {
  expect(() => createKeychain(null)).toThrow(/keytar/i);
  // Partial client (missing getPassword/deletePassword) must also fail closed.
  expect(() => createKeychain({ setPassword: () => {} })).toThrow(/keytar/i);
});

test('tokens are scoped by account -- one tenant cannot read another\'s token', async () => {
  const kc = createKeychain(mockKeytar(), { service: 'ourobores' });
  await kc.storeRefreshToken('tenant-a', 'rt-a');
  expect(await kc.getRefreshToken('tenant-b')).toBe(null);
  expect(await kc.getRefreshToken('tenant-a')).toBe('rt-a');
});

test('storeRefreshToken propagates SECURE_STORAGE_UNAVAILABLE instead of swallowing it', () => {
  const { createFileKeytar } = require('./fileKeytar');
  const keytar = createFileKeytar({
    safeStorage: { isEncryptionAvailable: () => false },
    filePath: 'k.json',
    fs: { readFileSync() { throw new Error('ENOENT'); }, writeFileSync() {} },
  });
  const kc = createKeychain(keytar);
  let caught = null;
  try { kc.storeRefreshToken('u', 'rt'); } catch (e) { caught = e; }
  expect(caught && caught.code).toBe('SECURE_STORAGE_UNAVAILABLE');
});
