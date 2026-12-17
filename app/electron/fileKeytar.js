'use strict';

const SECURE_STORAGE_UNAVAILABLE = 'SECURE_STORAGE_UNAVAILABLE';
const SECURE_STORAGE_MESSAGE =
  'Secure storage is unavailable on this computer, so sign-in and API keys cannot be saved. ' +
  'Enable your OS keychain or credential service, then try again.';

class SecureStorageUnavailableError extends Error {
  constructor() {
    super(SECURE_STORAGE_MESSAGE);
    this.name = 'SecureStorageUnavailableError';
    this.code = SECURE_STORAGE_UNAVAILABLE;
  }
}

function createFileKeytar({ safeStorage, filePath, fs }) {
  const requireEncryption = () => {
    if (!safeStorage.isEncryptionAvailable()) throw new SecureStorageUnavailableError();
  };
  const readStore = () => {
    try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return {}; }
  };
  const writeStore = (stored) => fs.writeFileSync(filePath, JSON.stringify(stored), 'utf8');
  const slot = (service, account) => `${service}:${account}`;

  return {
    setPassword(service, account, password) {
      requireEncryption();
      const stored = readStore();
      stored[slot(service, account)] = safeStorage.encryptString(password).toString('base64');
      writeStore(stored);
    },
    getPassword(service, account) {
      const enc = readStore()[slot(service, account)];
      if (!enc) return null;
      requireEncryption();
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    },
    deletePassword(service, account) {
      const stored = readStore();
      delete stored[slot(service, account)];
      writeStore(stored);
    },
  };
}

module.exports = {
  createFileKeytar,
  SecureStorageUnavailableError,
  SECURE_STORAGE_UNAVAILABLE,
  SECURE_STORAGE_MESSAGE,
};
