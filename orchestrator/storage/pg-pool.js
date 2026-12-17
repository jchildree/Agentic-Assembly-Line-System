'use strict';

const { Pool } = require('pg');

const POOL_DEFAULTS = Object.freeze({
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 15000,
});

// sslmode in the URL overrides the explicit ssl option inside pg, so it is
// removed here and the TLS policy is set in one place.
function normalizeUrl(raw) {
  const url = new URL(raw);
  url.searchParams.delete('sslmode');
  return url.toString();
}

function createPool(env = process.env) {
  const raw = env.DATABASE_URL;
  if (!raw) {
    throw new Error('DATABASE_URL is required');
  }
  const max = env.PG_POOL_MAX ? Number(env.PG_POOL_MAX) : POOL_DEFAULTS.max;
  if (!Number.isInteger(max) || max < 1) {
    throw new Error('PG_POOL_MAX must be a positive integer');
  }
  return new Pool({
    connectionString: normalizeUrl(raw),
    ssl: env.PG_SSL === 'disable' ? false : { rejectUnauthorized: true },
    max,
    idleTimeoutMillis: POOL_DEFAULTS.idleTimeoutMillis,
    connectionTimeoutMillis: POOL_DEFAULTS.connectionTimeoutMillis,
    statement_timeout: POOL_DEFAULTS.statement_timeout,
  });
}

module.exports = { createPool, POOL_DEFAULTS };
