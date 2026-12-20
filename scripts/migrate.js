#!/usr/bin/env node
'use strict';

const path = require('path');
const { runMigrations, getStatus } = require('../orchestrator/storage/migrator');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'orchestrator', 'storage', 'migrations');

function redact(message, url) {
  const text = String(message);
  if (!url) return text;
  return text.split(url).join('<DATABASE_URL redacted>');
}

async function main(argv) {
  const command = argv[2] || 'up';
  if (command !== 'up' && command !== 'status') {
    console.error('usage: node scripts/migrate.js [up|status]');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    return 2;
  }
  const { Client } = require('pg');
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    if (command === 'up') {
      const done = await runMigrations(client, MIGRATIONS_DIR, { log: line => console.log(line) });
      console.log(done.length ? 'applied ' + done.length + ' migration(s)' : 'schema is up to date');
    } else {
      const rows = await getStatus(client, MIGRATIONS_DIR);
      for (const row of rows) {
        console.log(row.state.padEnd(9) + row.version + ' ' + row.name);
      }
    }
    return 0;
  } catch (err) {
    console.error('migrate failed: ' + redact(err.message, url));
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module) {
  main(process.argv).then(code => {
    process.exitCode = code;
  });
}

module.exports = { main, redact };
