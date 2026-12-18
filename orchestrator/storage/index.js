'use strict';

const path = require('path');
const { assertStoreShape } = require('./interface');

const BACKENDS = ['file', 'postgres'];

// Explicit STORAGE_BACKEND wins; otherwise DATABASE_URL selects postgres;
// otherwise file.
function selectBackend(env = {}) {
  const explicit = env.STORAGE_BACKEND;
  if (explicit !== undefined && explicit !== '') {
    if (!BACKENDS.includes(explicit)) {
      throw new Error('STORAGE_BACKEND must be one of: ' + BACKENDS.join(', ') + ' (got ' + explicit + ')');
    }
    if (explicit === 'postgres' && !env.DATABASE_URL) {
      throw new Error('STORAGE_BACKEND=postgres requires DATABASE_URL');
    }
    return explicit;
  }
  return env.DATABASE_URL ? 'postgres' : 'file';
}

function makeFile({ dataDir, runsDir, tenantStorePath }) {
  const { createFileBackend } = require('./file-backend');
  const runs = runsDir || (dataDir && path.join(dataDir, 'runs'));
  const tenantPath = tenantStorePath || (dataDir && path.join(dataDir, 'tenant-store.json'));
  if (!runs || !tenantPath) {
    throw new Error('createStore: dataDir (or runsDir and tenantStorePath) is required for the file backend');
  }
  return { ...createFileBackend({ runsDir: runs, tenantStorePath: tenantPath }), close: async () => {} };
}

function makePostgres({ env, pool }) {
  const { createPgBackend } = require('./pg-backend');
  if (pool) return createPgBackend({ pool });
  const { createPool } = require('./pg-pool');
  return createPgBackend({ pool: createPool(env), ownsPool: true });
}

async function createStore({ env = process.env, dataDir, runsDir, tenantStorePath, backend, pool } = {}) {
  const kind = backend || selectBackend(env);
  if (!BACKENDS.includes(kind)) {
    throw new Error('createStore: unknown backend ' + kind);
  }
  const store = kind === 'file'
    ? makeFile({ dataDir, runsDir, tenantStorePath })
    : makePostgres({ env, pool });
  if (typeof store.close !== 'function') {
    throw new Error('storage backend is missing: close');
  }
  return assertStoreShape(store);
}

module.exports = { createStore, selectBackend, BACKENDS };
