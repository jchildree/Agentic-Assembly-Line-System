'use strict';

const { createFileKeytar, SecureStorageUnavailableError, SECURE_STORAGE_UNAVAILABLE } = require('./fileKeytar');

function memFs() {
  const files = new Map();
  return {
    files,
    readFileSync(p) {
      if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return files.get(p);
    },
    writeFileSync(p, data) { files.set(p, data); },
  };
}

const safe = (available) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => b.toString().replace(/^enc:/, ''),
});

test('round-trips a secret when encryption is available', () => {
  const fs = memFs();
  const k = createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs });
  k.setPassword('svc', 'acct', 'secret-value');
  expect(k.getPassword('svc', 'acct')).toBe('secret-value');
});

test('setPassword throws SecureStorageUnavailableError and writes nothing when encryption is unavailable', () => {
  const fs = memFs();
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  let caught = null;
  try { k.setPassword('svc', 'acct', 'x'); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(SecureStorageUnavailableError);
  expect(caught.code).toBe(SECURE_STORAGE_UNAVAILABLE);
  expect(fs.files.size).toBe(0);
});

test('getPassword throws when a stored secret exists but encryption is unavailable', () => {
  const fs = memFs();
  createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs }).setPassword('svc', 'acct', 'x');
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  expect(() => k.getPassword('svc', 'acct')).toThrow(SecureStorageUnavailableError);
});

test('getPassword returns null for an absent account even when encryption is unavailable', () => {
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs: memFs() });
  expect(k.getPassword('svc', 'nobody')).toBeNull();
});

test('deletePassword removes the entry without requiring encryption', () => {
  const fs = memFs();
  createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs }).setPassword('svc', 'acct', 'x');
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  k.deletePassword('svc', 'acct');
  expect(JSON.parse(fs.files.get('k.json'))).toEqual({});
});
