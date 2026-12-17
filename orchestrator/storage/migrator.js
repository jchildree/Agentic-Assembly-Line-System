'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILENAME_RE = /^(\d{4})_([a-z0-9_]+)\.sql$/;
const LEDGER_TABLE = 'schema_migrations';
const LOCK_KEY = 7310402;

class MigrationError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

function parseMigrationFilename(filename) {
  const m = FILENAME_RE.exec(filename);
  if (!m) throw new MigrationError('invalid migration filename: ' + filename);
  return { version: m[1], name: m[2], filename };
}

function checksumOf(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function listMigrations(dir) {
  const names = fs.readdirSync(dir).filter(n => n.endsWith('.sql')).sort();
  const seen = new Set();
  return names.map(filename => {
    const parsed = parseMigrationFilename(filename);
    if (seen.has(parsed.version)) {
      throw new MigrationError('duplicate migration version ' + parsed.version);
    }
    seen.add(parsed.version);
    const sql = fs.readFileSync(path.join(dir, filename), 'utf8');
    return { ...parsed, sql, checksum: checksumOf(sql) };
  });
}

function planMigrations(files, applied) {
  const byVersion = new Map(files.map(f => [f.version, f]));
  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (!file) {
      throw new MigrationError('applied migration ' + row.version + ' has no file on disk');
    }
    if (file.checksum !== row.checksum) {
      throw new MigrationError(
        'checksum mismatch for applied migration ' + row.version + ' (' + file.filename + '); refusing to run'
      );
    }
  }
  const appliedVersions = new Set(applied.map(r => r.version));
  const maxApplied = applied.reduce((max, r) => (r.version > max ? r.version : max), '');
  const pending = files.filter(f => !appliedVersions.has(f.version));
  for (const f of pending) {
    if (maxApplied && f.version < maxApplied) {
      throw new MigrationError(
        'pending migration ' + f.version + ' sorts before applied ' + maxApplied + '; refusing out-of-order apply'
      );
    }
  }
  return pending;
}

async function ensureLedgerTable(client) {
  await client.query(
    'CREATE TABLE IF NOT EXISTS ' + LEDGER_TABLE + ' (' +
      'version TEXT PRIMARY KEY, ' +
      'name TEXT NOT NULL, ' +
      'checksum TEXT NOT NULL, ' +
      'applied_at TIMESTAMPTZ NOT NULL DEFAULT now())'
  );
}

async function readApplied(client) {
  const res = await client.query(
    'SELECT version, name, checksum FROM ' + LEDGER_TABLE + ' ORDER BY version'
  );
  return res.rows;
}

async function runMigrations(client, dir, { log = () => {} } = {}) {
  const files = listMigrations(dir);
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    await ensureLedgerTable(client);
    const pending = planMigrations(files, await readApplied(client));
    const done = [];
    for (const f of pending) {
      await client.query('BEGIN');
      try {
        await client.query(f.sql);
        await client.query(
          'INSERT INTO ' + LEDGER_TABLE + ' (version, name, checksum) VALUES ($1, $2, $3)',
          [f.version, f.name, f.checksum]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new MigrationError('migration ' + f.filename + ' failed: ' + err.message, { cause: err });
      }
      log('applied ' + f.version + ' ' + f.name);
      done.push(f.version);
    }
    return done;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
}

async function getStatus(client, dir) {
  const files = listMigrations(dir);
  const present = await client.query(
    "SELECT to_regclass('public." + LEDGER_TABLE + "') IS NOT NULL AS present"
  );
  const applied = present.rows[0] && present.rows[0].present ? await readApplied(client) : [];
  const byVersion = new Map(applied.map(r => [r.version, r]));
  return files.map(f => {
    const row = byVersion.get(f.version);
    let state = 'pending';
    if (row) state = row.checksum === f.checksum ? 'applied' : 'modified';
    return { version: f.version, name: f.name, state };
  });
}

module.exports = {
  parseMigrationFilename,
  checksumOf,
  listMigrations,
  planMigrations,
  runMigrations,
  getStatus,
  MigrationError,
};
