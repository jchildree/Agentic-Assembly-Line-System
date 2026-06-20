'use strict';

// Q10/Q12 OS-keychain custody for the OAuth REFRESH token. Main process only.
// Wraps an injected keytar-shaped client (tests pass a mock); the real keytar
// native module is wired at app composition. The renderer never calls this --
// it receives only a short-lived JWT over IPC.

function createKeychain(keytar, options = {}) {
  if (
    !keytar ||
    typeof keytar.setPassword !== 'function' ||
    typeof keytar.getPassword !== 'function' ||
    typeof keytar.deletePassword !== 'function'
  ) {
    throw new Error('keytar-shaped client is required (setPassword/getPassword/deletePassword)');
  }
  const service = options.service || 'ourobores';

  return {
    storeRefreshToken: (account, token) => keytar.setPassword(service, account, token),
    getRefreshToken: (account) => keytar.getPassword(service, account),
    clearRefreshToken: (account) => keytar.deletePassword(service, account),
  };
}

module.exports = { createKeychain };
