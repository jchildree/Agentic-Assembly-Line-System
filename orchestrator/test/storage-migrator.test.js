'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseMigrationFilename,
  checksumOf,
  listMigrations,
  planMigrations,
  runMigrations,
  MigrationError,
} = require('../storage/migrator');
const { redact } = require('../../scripts/migrate');

function makeDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

function fakeClient({ applied = [], failOn = null } = {}) {
  const log = [];
  return {
    log,
    async query(text, params) {
      void params;
      log.push(text.trim().split(/\s+/).slice(0, 2).join(' '));
      if (failOn && text.includes(failOn)) throw new Error('boom: ' + failOn);
      if (text.includes('SELECT version, name, checksum')) return { rows: applied };
      return { rows: [] };
    },
  };
}

describe('migration filename parsing', () => {
  test('accepts NNNN_name.sql and returns version and name', () => {
    expect(parseMigrationFilename('0001_tenants.sql')).toEqual({
      version: '0001',
      name: 'tenants',
      filename: '0001_tenants.sql',
    });
  });

  test('rejects malformed filenames', () => {
    for (const bad of ['1_tenants.sql', '0001-Tenants.sql', '0001_tenants.txt', 'tenants.sql']) {
      expect(() => parseMigrationFilename(bad)).toThrow(MigrationError);
    }
  });
});

describe('checksum', () => {
  test('is CRLF and LF insensitive and 64 hex chars', () => {
    expect(checksumOf('a\r\nb')).toBe(checksumOf('a\nb'));
    expect(checksumOf('a\nb')).toMatch(/^[0-9a-f]{64}$/);
  });

  test('changes when content changes', () => {
    expect(checksumOf('a\nb')).not.toBe(checksumOf('a\nc'));
  });
});

describe('listMigrations ordering', () => {
  test('returns files sorted by version', () => {
    const dir = makeDir({ '0002_b.sql': 'SELECT 2;', '0001_a.sql': 'SELECT 1;' });
    expect(listMigrations(dir).map(f => f.version)).toEqual(['0001', '0002']);
  });

  test('rejects two files that share a version', () => {
    const dir = makeDir({ '0001_a.sql': 'SELECT 1;', '0001_b.sql': 'SELECT 1;' });
    expect(() => listMigrations(dir)).toThrow(/duplicate migration version 0001/);
  });
});

describe('planMigrations', () => {
  const files = [
    { version: '0001', name: 'a', filename: '0001_a.sql', sql: 'SELECT 1;', checksum: checksumOf('SELECT 1;') },
    { version: '0002', name: 'b', filename: '0002_b.sql', sql: 'SELECT 2;', checksum: checksumOf('SELECT 2;') },
  ];

  test('returns only pending files', () => {
    const applied = [{ version: '0001', name: 'a', checksum: checksumOf('SELECT 1;') }];
    expect(planMigrations(files, applied).map(f => f.version)).toEqual(['0002']);
  });

  test('refuses an applied migration whose checksum changed', () => {
    const applied = [{ version: '0001', name: 'a', checksum: checksumOf('SELECT 999;') }];
    expect(() => planMigrations(files, applied)).toThrow(/checksum mismatch for applied migration 0001/);
  });

  test('refuses an applied migration whose file is missing', () => {
    const applied = [{ version: '0009', name: 'gone', checksum: 'x' }];
    expect(() => planMigrations(files, applied)).toThrow(/applied migration 0009 has no file/);
  });

  test('refuses a pending migration that sorts before an applied one', () => {
    const applied = [{ version: '0002', name: 'b', checksum: checksumOf('SELECT 2;') }];
    expect(() => planMigrations(files, applied)).toThrow(/sorts before applied 0002/);
  });
});

describe('runMigrations', () => {
  test('applies each pending file inside its own BEGIN and COMMIT', async () => {
    const dir = makeDir({ '0001_a.sql': 'SELECT 1;', '0002_b.sql': 'SELECT 2;' });
    const client = fakeClient();
    const done = await runMigrations(client, dir);
    expect(done).toEqual(['0001', '0002']);
    const begins = client.log.filter(s => s === 'BEGIN');
    const commits = client.log.filter(s => s === 'COMMIT');
    expect(begins).toHaveLength(2);
    expect(commits).toHaveLength(2);
  });

  test('rolls back a failing file and throws MigrationError', async () => {
    const dir = makeDir({ '0001_bad.sql': 'CREATE TABLE bad_table (x int);' });
    const client = fakeClient({ failOn: 'CREATE TABLE bad_table' });
    await expect(runMigrations(client, dir)).rejects.toThrow(MigrationError);
    expect(client.log).toContain('ROLLBACK');
    expect(client.log).not.toContain('COMMIT');
  });

  test('is a no-op when every file is already applied with matching checksums', async () => {
    const sql = 'SELECT 1;';
    const dir = makeDir({ '0001_a.sql': sql });
    const client = fakeClient({ applied: [{ version: '0001', name: 'a', checksum: checksumOf(sql) }] });
    expect(await runMigrations(client, dir)).toEqual([]);
    expect(client.log).not.toContain('BEGIN');
  });
});

describe('redact', () => {
  test('removes the connection string from error text', () => {
    const url = 'postgresql://user:secret@host.neon.tech/db?sslmode=require';
    const out = redact('connect failed for ' + url + ' now', url);
    expect(out).not.toContain('secret');
    expect(out).not.toContain(url);
    expect(out).toContain('<DATABASE_URL redacted>');
  });
});
