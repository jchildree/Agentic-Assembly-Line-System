'use strict';

const path = require('path');
const { createPool } = require('../../storage/pg-pool');
const { runMigrations } = require('../../storage/migrator');

const MIG_DIR = path.join(__dirname, '..', '..', 'storage', 'migrations');

function testPool(max = 5) {
  return createPool({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    PG_SSL: process.env.PG_SSL || 'disable',
    PG_POOL_MAX: String(max),
  });
}

async function resetDb(pool) {
  const client = await pool.connect();
  try {
    await runMigrations(client, MIG_DIR);
    await client.query('TRUNCATE ledger_entries, stripe_customers, runs, tenants RESTART IDENTITY CASCADE');
  } finally {
    client.release();
  }
}

async function ensureTenant(pool, id) {
  await pool.query('INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING', [id]);
}

async function ledgerRows(pool, tenantId) {
  const { rows } = await pool.query(
    `SELECT kind, amount_micros::text AS amount_micros, idem_key, run_id
       FROM ledger_entries WHERE tenant_id = $1 ORDER BY entry_id`,
    [tenantId]
  );
  return rows;
}

module.exports = { testPool, resetDb, ensureTenant, ledgerRows };
