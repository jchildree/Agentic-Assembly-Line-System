'use strict';

const { createPool } = require('../../storage/pg-pool');

const REAL = 'real-postgres';

function selectTestBackend(env = process.env) {
  if (typeof env.TEST_DATABASE_URL === 'string' && env.TEST_DATABASE_URL.length > 0) {
    return { kind: REAL, connectionString: env.TEST_DATABASE_URL, ssl: env.PG_SSL || 'disable' };
  }
  throw new Error(
    'storage contract tests need a real Postgres: set TEST_DATABASE_URL ' +
      '(see the postgres service in docker-compose.yml). There is no in-process fallback.'
  );
}

async function openTestPool(backend) {
  const pool = createPool({
    DATABASE_URL: backend.connectionString,
    PG_SSL: backend.ssl,
    PG_POOL_MAX: '20',
  });
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end().catch(() => {});
    throw new Error('TEST_DATABASE_URL is set but Postgres is unreachable: ' + err.message);
  }
  return { pool, backend, close: () => pool.end() };
}

module.exports = { selectTestBackend, openTestPool, REAL };
