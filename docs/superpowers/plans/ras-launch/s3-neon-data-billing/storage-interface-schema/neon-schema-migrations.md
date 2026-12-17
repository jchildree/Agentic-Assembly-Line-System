# Neon Postgres Schema and Migration Runner Implementation Plan

> For agentic workers: execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking. Stop and report if any seam contract in the "Seam contracts" section does not match the repo.

**Plan ID:** ras-launch / s3-neon-data-billing / storage-interface-schema / neon-schema-migrations
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing on Neon)
**Estimated size:** ~60k execution tokens (leaf, single session)

## Goal

Create the ordered SQL migrations that define the Neon Postgres schema contract for tenants, the
money ledger (integer micro-dollar, idempotent per tenant), the Stripe customer mapping (replacing
the `TENANT_MAP` env JSON), and per-tenant run records. Create a dependency-light migration runner
(`orchestrator/storage/migrator.js`) with a CLI (`scripts/migrate.js`) that applies migrations in
lexical order inside transactions, records version, name and SHA-256 checksum in a
`schema_migrations` table, refuses re-application and checksum drift, and reads `DATABASE_URL`
without ever logging it. Add a pure unit test suite and a Postgres integration suite gated on
`DATABASE_URL_TEST`.

Out of scope (owned by later plans): the Postgres-backed tenant store, wallet and ledger
implementation in `orchestrator/` modules; backfill from the flat-file tenant store and runs ledger;
wiring into `orchestrator/server.js`; Render or Docker startup ordering; Neon project provisioning.

## Seam contracts

### Inputs this plan needs

| Input | Source | Used for |
|---|---|---|
| `DATABASE_URL` env var (Neon connection string, `sslmode=require`) | Owner provisions Neon; s4 deploy plan injects it | CLI runtime only. Never logged. |
| `DATABASE_URL_TEST` env var (disposable Neon branch or local Postgres) | Developer / CI | Integration test only. Must differ from `DATABASE_URL`. |
| Tenant slug rule: `/^[a-z0-9][a-z0-9_-]*$/i` in `orchestrator/tenant-scope.js` | Existing repo code (ADR-021) | Mirrored as `tenants.tenant_id` CHECK constraint |
| Wallet money convention: `kind` values `'credit'` and `'debit'` in `orchestrator/wallet.js` | Existing repo code (ADR-022) | `ledger_entries.kind` CHECK constraint |

### Outputs this plan provides (schema contract)

Consumed by the Postgres backend plan and wiring plans. Names below are frozen by this plan.

**Migration directory:** `orchestrator/storage/migrations/` containing `0001_tenants.sql`,
`0002_ledger_entries.sql`, `0003_stripe_customers.sql`, `0004_runs.sql`.

**Table `tenants`**
- `tenant_id TEXT PRIMARY KEY` (slug, 1-128 chars)
- `display_name TEXT NOT NULL DEFAULT ''`
- `tier TEXT NOT NULL DEFAULT 'trial'`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

**Table `ledger_entries`** (append-only; balance = sum of credits minus sum of debits, never stored)
- `entry_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`
- `tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id)`
- `kind TEXT NOT NULL CHECK (kind IN ('credit','debit'))`
- `amount_micros BIGINT NOT NULL CHECK (amount_micros > 0)` (1 USD = 1000000 micros)
- `idem_key TEXT NOT NULL` (1-255 chars)
- `stripe_ref TEXT NULL`
- `run_id TEXT NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `CONSTRAINT ledger_entries_tenant_idem_key UNIQUE (tenant_id, idem_key)`
- Index `ledger_entries_tenant_created_idx (tenant_id, created_at)`

Idempotent write contract for the backend plan: `INSERT ... ON CONFLICT (tenant_id, idem_key) DO NOTHING`
and treat zero affected rows as "already applied".

**Table `stripe_customers`**
- `stripe_customer_id TEXT PRIMARY KEY` (unique, 1-255 chars)
- `tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- Index `stripe_customers_tenant_id_idx (tenant_id)`

**Table `runs`**
- `tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE`
- `run_id TEXT NOT NULL` (1-128 chars)
- `state TEXT NOT NULL`
- `snapshot JSONB NOT NULL DEFAULT '{}'::jsonb`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `PRIMARY KEY (tenant_id, run_id)`
- Index `runs_tenant_created_idx (tenant_id, created_at DESC)`

**Bookkeeping table `schema_migrations`** (created by the runner, not by a migration file)
- `version TEXT PRIMARY KEY` (4-digit prefix, e.g. `0001`)
- `name TEXT NOT NULL`
- `checksum TEXT NOT NULL` (lowercase hex SHA-256 of the file text, CRLF normalized to LF)
- `applied_at TIMESTAMPTZ NOT NULL DEFAULT now()`

**Runner module** `orchestrator/storage/migrator.js` exports:
- `parseMigrationFilename(filename) -> { version, name, filename }`
- `checksumOf(text) -> string`
- `listMigrations(dir) -> [{ version, name, filename, sql, checksum }]`
- `planMigrations(files, applied) -> files[]` (pending only; throws on drift)
- `runMigrations(client, dir, { log }) -> string[]` (versions applied this call)
- `getStatus(client, dir) -> [{ version, name, state }]` where state is `applied`, `pending` or `modified`
- `MigrationError` class

`client` is any object with `async query(text, params)` returning `{ rows }` (the `pg` Client satisfies this).

**CLI** `scripts/migrate.js`: `node scripts/migrate.js up|status`, exposed as npm scripts
`db:migrate` and `db:status`. Exit 0 on success, 1 on failure, 2 on usage or missing `DATABASE_URL`.

### Consumed by other plans

- Postgres backend plan: table and column names above, plus the module exports.
- s4 deploy plan: runs `npm run db:migrate` as a pre-start step against `DATABASE_URL`.

## Files touched (exact)

Create:
- `orchestrator/storage/migrations/0001_tenants.sql`
- `orchestrator/storage/migrations/0002_ledger_entries.sql`
- `orchestrator/storage/migrations/0003_stripe_customers.sql`
- `orchestrator/storage/migrations/0004_runs.sql`
- `orchestrator/storage/migrator.js`
- `scripts/migrate.js`
- `orchestrator/test/storage-migrator.test.js`
- `orchestrator/test/storage-migrator-db.test.js`

Modify:
- `package.json` (add `pg` dependency and `db:migrate` / `db:status` scripts)
- `package-lock.json` (regenerated by `npm install`; no hand edits)

Do not touch: `orchestrator/server.js`, `server/index.js`, `orchestrator/tenant-store.js`,
`orchestrator/wallet.js`, `orchestrator/ledger.js`, `Dockerfile`, `render.yaml`.

Encoding: all files ASCII only, LF line endings. Write every file with ASCII hyphens and straight quotes.

## Task 0: Branch and baseline

- [ ] **Step 1: Confirm branch is not main**

Run:
```
git branch --show-current
```
Expected: a branch name other than `main` or `master`. Current value is `feat/ouroboros-console`, which is acceptable. If the output is `main`, run `git switch -c feat/ras-neon-migrations` first.

- [ ] **Step 2: Record the baseline test result**

Run:
```
npx jest --silent
```
Expected: the suite runs. Record the pass and fail counts in the execution log. Do not proceed if failures are unrelated to this plan and not explained; report them instead.

## Task 1: Add the pg dependency and npm scripts

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json` (generated)

- [ ] **Step 1: Install pg**

Run:
```
npm install pg@^8.11.3
```
Expected: `added` or `up to date` line from npm, exit code 0. `package.json` now contains `"pg": "^8.11.3"` under `dependencies`.

- [ ] **Step 2: Add the migration scripts**

Edit `package.json` so the `scripts` object contains these two entries (add them next to the existing `test` script; keep all other entries):
```json
    "db:migrate": "node scripts/migrate.js up",
    "db:status": "node scripts/migrate.js status",
```

- [ ] **Step 3: Verify JSON parses and the scripts resolve**

Run:
```
node -e "const p=require('./package.json'); console.log(p.scripts['db:migrate'], '|', p.scripts['db:status'], '|', p.dependencies.pg)"
```
Expected output:
```
node scripts/migrate.js up | node scripts/migrate.js status | ^8.11.3
```

- [ ] **Step 4: Commit**

Run:
```
git add package.json package-lock.json
git commit -m "chore(storage): add pg dependency and db migration scripts" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

## Task 2: Unit tests for filename parsing, checksum, ordering and planning (red)

**Files:**
- Create: `orchestrator/test/storage-migrator.test.js`

- [ ] **Step 1: Write the failing unit test file**

Create `orchestrator/test/storage-migrator.test.js` with exactly this content:
```js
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
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:
```
npx jest orchestrator/test/storage-migrator.test.js
```
Expected: FAIL with `Cannot find module '../storage/migrator'` (the module does not exist yet). Exit code non-zero.

## Task 3: Implement the runner module (green for unit tests)

**Files:**
- Create: `orchestrator/storage/migrator.js`

- [ ] **Step 1: Write the module**

Create `orchestrator/storage/migrator.js` with exactly this content:
```js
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
```

- [ ] **Step 2: Run the unit tests**

The unit test imports `redact` from `scripts/migrate.js`, which is created in Task 4. Until then the suite fails on that import. Create the CLI in Task 4 and then run both.

## Task 4: CLI entry with redaction

**Files:**
- Create: `scripts/migrate.js`

- [ ] **Step 1: Write the CLI**

Create `scripts/migrate.js` with exactly this content:
```js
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
```

- [ ] **Step 2: Run the unit tests (green)**

Run:
```
npx jest orchestrator/test/storage-migrator.test.js
```
Expected output ends with:
```
Tests:       13 passed, 13 total
```
Exit code 0.

- [ ] **Step 3: Commit runner and unit tests**

Run:
```
git add orchestrator/storage/migrator.js scripts/migrate.js orchestrator/test/storage-migrator.test.js
git commit -m "feat(storage): migration runner with checksum drift guard" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

## Task 5: SQL migrations

**Files:**
- Create: `orchestrator/storage/migrations/0001_tenants.sql`
- Create: `orchestrator/storage/migrations/0002_ledger_entries.sql`
- Create: `orchestrator/storage/migrations/0003_stripe_customers.sql`
- Create: `orchestrator/storage/migrations/0004_runs.sql`

- [ ] **Step 1: Create 0001_tenants.sql**

Content (ASCII, LF):
```sql
CREATE TABLE tenants (
  tenant_id    TEXT PRIMARY KEY
    CHECK (char_length(tenant_id) BETWEEN 1 AND 128
           AND tenant_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$'),
  display_name TEXT NOT NULL DEFAULT '',
  tier         TEXT NOT NULL DEFAULT 'trial',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

- [ ] **Step 2: Create 0002_ledger_entries.sql**

Content (ASCII, LF):
```sql
CREATE TABLE ledger_entries (
  entry_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(tenant_id),
  kind          TEXT NOT NULL CHECK (kind IN ('credit', 'debit')),
  amount_micros BIGINT NOT NULL CHECK (amount_micros > 0),
  idem_key      TEXT NOT NULL CHECK (char_length(idem_key) BETWEEN 1 AND 255),
  stripe_ref    TEXT NULL,
  run_id        TEXT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entries_tenant_idem_key UNIQUE (tenant_id, idem_key)
);

CREATE INDEX ledger_entries_tenant_created_idx
  ON ledger_entries (tenant_id, created_at);
```

- [ ] **Step 3: Create 0003_stripe_customers.sql**

Content (ASCII, LF):
```sql
CREATE TABLE stripe_customers (
  stripe_customer_id TEXT PRIMARY KEY
    CHECK (char_length(stripe_customer_id) BETWEEN 1 AND 255),
  tenant_id          TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX stripe_customers_tenant_id_idx
  ON stripe_customers (tenant_id);
```

- [ ] **Step 4: Create 0004_runs.sql**

Content (ASCII, LF):
```sql
CREATE TABLE runs (
  tenant_id  TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  run_id     TEXT NOT NULL CHECK (char_length(run_id) BETWEEN 1 AND 128),
  state      TEXT NOT NULL,
  snapshot   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id)
);

CREATE INDEX runs_tenant_created_idx
  ON runs (tenant_id, created_at DESC);
```

- [ ] **Step 5: Verify ASCII and lexical order**

Run:
```
node -e "const fs=require('fs');const d='orchestrator/storage/migrations';const n=fs.readdirSync(d).sort();console.log(n.join(' '));for(const f of n){const t=fs.readFileSync(d+'/'+f,'utf8');if(/[^\x00-\x7F]/.test(t))throw new Error('non-ASCII in '+f)}console.log('ascii ok')"
```
Expected output:
```
0001_tenants.sql 0002_ledger_entries.sql 0003_stripe_customers.sql 0004_runs.sql
ascii ok
```

## Task 6: Postgres integration tests (red then green)

**Files:**
- Create: `orchestrator/test/storage-migrator-db.test.js`

- [ ] **Step 1: Write the integration test**

Create `orchestrator/test/storage-migrator-db.test.js` with exactly this content:
```js
'use strict';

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

  test('applies all four migrations once and is idempotent', async () => {
    expect(await runMigrations(client, MIG_DIR)).toEqual(['0001', '0002', '0003', '0004']);
    expect(await runMigrations(client, MIG_DIR)).toEqual([]);
  });

  test('getStatus reports every migration applied', async () => {
    const rows = await getStatus(client, MIG_DIR);
    expect(rows.map(r => r.state)).toEqual(['applied', 'applied', 'applied', 'applied']);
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
```
- [ ] **Step 2: Confirm the gated suite skips without the env var**

Run (PowerShell or Git Bash, with the variable unset):
```
npx jest orchestrator/test/storage-migrator-db.test.js
```
Expected output ends with:
```
Tests:       6 skipped, 6 total
```
Exit code 0.

- [ ] **Step 3: Run against a disposable database (red then green)**

Set `DATABASE_URL_TEST` to a disposable database (a Neon branch created for testing, or a local Postgres). Never point it at the production branch. Then run:
```
npx jest orchestrator/test/storage-migrator-db.test.js --runInBand
```
Expected output ends with:
```
Tests:       6 passed, 6 total
```
If any test fails, fix the SQL in the relevant migration file. Do not weaken the assertion. Edit migration files only while no shared database has applied them; once a file has been applied to a shared database, a checksum change is refused by design and a new numbered migration must be added instead.

## Task 7: Verify the CLI end to end

- [ ] **Step 1: Status before apply**

With `DATABASE_URL` set to the disposable database (never production in this plan):
```
node scripts/migrate.js status
```
Expected output (after `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` on the disposable database):
```
pending  0001 tenants
pending  0002 ledger_entries
pending  0003 stripe_customers
pending  0004 runs
```

- [ ] **Step 2: Apply**

Run:
```
node scripts/migrate.js up
```
Expected output:
```
applied 0001 tenants
applied 0002 ledger_entries
applied 0003 stripe_customers
applied 0004 runs
applied 4 migration(s)
```
Exit code 0.

- [ ] **Step 3: Re-run is a no-op**

Run:
```
npm run db:migrate
```
Expected output ends with `schema is up to date`, exit code 0.

- [ ] **Step 4: Missing URL fails closed**

Run with the variable unset:
```
node scripts/migrate.js up
```
Expected output: `DATABASE_URL is not set` on stderr, exit code 2.

- [ ] **Step 5: Drift is refused and the URL is not printed**

Temporarily append one space to the end of `orchestrator/storage/migrations/0001_tenants.sql`, run `node scripts/migrate.js up`, then remove that space again so the file matches git.
Expected stderr: `migrate failed: checksum mismatch for applied migration 0001 (0001_tenants.sql); refusing to run`, exit code 1. The output must not contain the connection string. Check by running `node scripts/migrate.js up 2>&1` and confirming that the `postgres` scheme text is absent from the output.

Confirm the file is clean with `git diff --stat -- orchestrator/storage/migrations/0001_tenants.sql`, which must print nothing.

## Task 8: Full verification and commit

- [ ] **Step 1: Run the full Jest suite**

Run:
```
npx jest
```
Expected: the 13 unit tests pass. The 6 integration tests report `skipped` when `DATABASE_URL_TEST` is unset. Existing suites remain green. Record the totals.

- [ ] **Step 2: Run the secret scan**

Run:
```
node scripts/secret-scan.js
```
Expected: exit code 0. A failure here means a connection string or key was committed. Stop and remove it.

- [ ] **Step 3: Commit migrations and integration tests**

Run:
```
git add orchestrator/storage/migrations orchestrator/test/storage-migrator-db.test.js
git commit -m "feat(storage): neon schema for tenants, ledger, stripe customers and runs" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

## Acceptance criteria

- Four migration files exist in lexical order and apply cleanly to an empty Postgres database.
- `ledger_entries` stores amounts as `BIGINT amount_micros` and enforces `UNIQUE (tenant_id, idem_key)`.
- `stripe_customers` has a unique `stripe_customer_id` and a foreign key to `tenants`.
- `runs` is keyed by `(tenant_id, run_id)`.
- The runner refuses re-application, refuses checksum drift, refuses out-of-order pending files, rolls back a failing file, and never prints `DATABASE_URL`.
- Unit tests (13) pass without any database. Integration tests (6) pass when `DATABASE_URL_TEST` is set to a disposable database and skip otherwise.
- All files are ASCII with LF endings.

## Risks and notes

- Migrations must not use `CREATE INDEX CONCURRENTLY` or other statements that cannot run inside a transaction. The runner wraps each file in BEGIN and COMMIT.
- The runner takes `pg_advisory_lock` so two concurrent deploys cannot apply the same file. Neon supports session advisory locks through a direct (non-pooler) connection string. If `DATABASE_URL` points at the PgBouncer pooler, the lock is per-connection and must be replaced with a `pg_advisory_xact_lock` inside a transaction. Record that as a follow-up if the owner chooses the pooler URL.
- Checksums hash LF-normalized text so Windows CRLF checkouts do not trigger false drift.
- The backfill from the flat-file tenant store and runs ledger is a separate plan. This plan only creates empty tables.
- `tier` values are not constrained here because the allowed tier list lives in `orchestrator/tier-limits.js` and belongs to the Postgres backend plan.
