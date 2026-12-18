'use strict';

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { runMigrations, getStatus } = require('../storage/migrator');

const TEST_URL = process.env.DATABASE_URL_TEST;
const suite = TEST_URL ? describe : describe.skip;
const MIG_DIR = path.join(__dirname, '..', 'storage', 'migrations');

suite('storage migrations against a disposable Postgres', () => {
  let client;

  beforeAll(async () => {
    if (process.env.DATABASE_URL && process.env.DATABASE_URL === TEST_URL) {
      throw new Error('DATABASE_URL_TEST must not equal DATABASE_URL');
    }
    client = new Client({ connectionString: TEST_URL });
    await client.connect();
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
  });

  afterAll(async () => {
    if (client) await client.end();
  });

  test('applies every migration once and is idempotent', async () => {
    expect(await runMigrations(client, MIG_DIR)).toEqual(
      fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, 4)).sort()
    );
    expect(await runMigrations(client, MIG_DIR)).toEqual([]);
  });

  test('getStatus reports every migration applied', async () => {
    const rows = await getStatus(client, MIG_DIR);
    expect(rows.length).toBeGreaterThanOrEqual(7);
    expect(rows.every(r => r.state === 'applied')).toBe(true);
  });

  test('ledger_entries rejects a duplicate (tenant_id, idem_key)', async () => {
    await client.query("INSERT INTO tenants (tenant_id) VALUES ('acme')");
    await client.query(
      "INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key) VALUES ('acme', 'credit', 1000000, 'k1')"
    );
    await expect(
      client.query(
        "INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key) VALUES ('acme', 'credit', 1000000, 'k1')"
      )
    ).rejects.toThrow(/duplicate key value/);
  });

  test('ledger_entries rejects a non-positive BIGINT micro-dollar amount', async () => {
    await expect(
      client.query(
        "INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key) VALUES ('acme', 'debit', 0, 'k2')"
      )
    ).rejects.toThrow(/check constraint/);
  });

  test('stripe_customers requires a known tenant and a unique customer id', async () => {
    await expect(
      client.query(
        "INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_1', 'ghost')"
      )
    ).rejects.toThrow(/foreign key/);
    await client.query(
      "INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_1', 'acme')"
    );
    await expect(
      client.query(
        "INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_1', 'acme')"
      )
    ).rejects.toThrow(/duplicate key value/);
  });

  test('runs are keyed by (tenant_id, run_id) and allow the same run_id per tenant only once', async () => {
    await client.query("INSERT INTO tenants (tenant_id) VALUES ('other')");
    await client.query("INSERT INTO runs (tenant_id, run_id, state) VALUES ('acme', 'r1', 'INIT')");
    await expect(
      client.query("INSERT INTO runs (tenant_id, run_id, state) VALUES ('acme', 'r1', 'INIT')")
    ).rejects.toThrow(/duplicate key value/);
    await client.query("INSERT INTO runs (tenant_id, run_id, state) VALUES ('other', 'r1', 'INIT')");
  });
});
