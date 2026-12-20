'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { defineStoreContract } = require('./store-contract');
const { createFileBackend } = require('../../storage/file-backend');

defineStoreContract('file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-contract-file-'));
  const backend = createFileBackend({
    runsDir: path.join(dir, 'runs'),
    tenantStorePath: path.join(dir, 'tenant-store.json'),
  });
  return {
    backend,
    cleanup: async () => fs.rmSync(dir, { recursive: true, force: true }),
  };
});
