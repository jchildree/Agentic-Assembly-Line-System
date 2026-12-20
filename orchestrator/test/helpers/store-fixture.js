'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStore } = require('../../storage');

async function makeFileStore(prefix = 'aal-store-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const store = await createStore({
    env: { STORAGE_BACKEND: 'file' },
    runsDir: dir,
    tenantStorePath: path.join(dir, 'tenant-store.json'),
  });
  return { store, dir };
}

module.exports = { makeFileStore };
