#!/usr/bin/env node
'use strict';

// Usage: node scripts/migrate-flat-files-to-pg.js [--dry-run|--apply]
//   --mapping FILE (required for any data) [--runs-dir DIR] [--tenant-store FILE]
//   [--report FILE] [--manifest FILE] [--database-url URL]
// Dry-run is the default and writes nothing. Exit: 0 passed, 1 drift, 2 blocked
// or runtime failure, 64 usage.

const fs = require('fs');
const path = require('path');

const core = require('../orchestrator/migration/flat-file-migration');

const { EXIT } = core;

function usageError(message) {
  const err = new Error(message);
  err.exitCode = EXIT.usage;
  return err;
}

function requireValue(argv, i, flag) {
  if (i >= argv.length || argv[i].startsWith('--')) {
    throw usageError(flag + ' requires a value');
  }
  return argv[i];
}

function parseCliArgs(argv, env = process.env) {
  const opts = {
    mode: 'dry-run',
    runsDir: 'runs',
    tenantStore: null,
    mapping: null,
    reportPath: null,
    manifestPath: null,
    databaseUrl: env.DATABASE_URL || null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.mode = 'apply';
    else if (a === '--dry-run') opts.mode = 'dry-run';
    else if (a === '--runs-dir') opts.runsDir = requireValue(argv, ++i, a);
    else if (a === '--tenant-store') opts.tenantStore = requireValue(argv, ++i, a);
    else if (a === '--mapping') opts.mapping = requireValue(argv, ++i, a);
    else if (a === '--report') opts.reportPath = requireValue(argv, ++i, a);
    else if (a === '--manifest') opts.manifestPath = requireValue(argv, ++i, a);
    else if (a === '--database-url') opts.databaseUrl = requireValue(argv, ++i, a);
    else throw usageError('unknown argument ' + a);
  }
  if (!opts.tenantStore) opts.tenantStore = path.join(opts.runsDir, 'tenant-store.json');
  if (!opts.manifestPath) opts.manifestPath = path.join(opts.runsDir, 'migrations', 'flat-file-manifest.json');
  return opts;
}

function defaultCreateTarget(databaseUrl, env) {
  const { createPool } = require('../orchestrator/storage/pg-pool');
  const { createPgTarget } = require('../orchestrator/migration/pg-target');
  const pool = createPool({ ...env, DATABASE_URL: databaseUrl });
  return createPgTarget({ pool, ownsPool: true });
}

function readManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    throw new Error('import manifest is corrupt (' + manifestPath + '): ' + err.message);
  }
}

async function main(argv, deps = {}) {
  const stdout = deps.stdout || process.stdout;
  const now = deps.now || (() => new Date());
  const env = deps.env || process.env;
  const opts = parseCliArgs(argv, env);
  if (opts.mode === 'apply' && !opts.databaseUrl) {
    throw usageError('--apply requires --database-url or DATABASE_URL');
  }

  const mapping = core.loadMapping(opts.mapping);
  const sources = core.readSources({ runsDir: opts.runsDir, tenantStorePath: opts.tenantStore });
  const plan = core.planImport(sources, mapping);
  const manifest = readManifest(opts.manifestPath);
  const blockers = [...sources.errors, ...plan.blockers, ...core.checkManifest(manifest, sources)];
  const beforeMicros = core.beforeBalancesMicros(plan);
  const legacyMicrosByTenant = core.legacyBalances(opts.runsDir, plan);

  let writeCounts = null;
  let afterMicros = null;
  if (opts.databaseUrl) {
    const createTarget = deps.createTarget || (url => defaultCreateTarget(url, env));
    const target = await createTarget(opts.databaseUrl);
    try {
      await target.assertSchema();
      if (opts.mode === 'dry-run') {
        writeCounts = await core.previewImport(target, plan);
      } else if (blockers.length === 0) {
        writeCounts = await core.applyImport(target, plan);
        afterMicros = await target.sumMicrosByKeys(core.ledgerKeysOf(plan));
      }
    } finally {
      await target.close();
    }
  }

  const generatedAt = now().toISOString();
  const report = core.buildReport({
    mode: opts.mode,
    generatedAt,
    sources,
    plan,
    blockers,
    beforeMicros,
    afterMicros,
    legacyMicrosByTenant,
    writeCounts,
    mappingPath: opts.mapping,
  });

  if (opts.mode === 'apply') {
    const reportPath = opts.reportPath ||
      path.join(opts.runsDir, 'migrations', 'flat-file-' + generatedAt.replace(/[:.]/g, '-') + '.json');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    stdout.write('report written: ' + reportPath + '\n');
    if (writeCounts !== null) {
      fs.mkdirSync(path.dirname(opts.manifestPath), { recursive: true });
      fs.writeFileSync(opts.manifestPath, JSON.stringify(core.buildManifest(sources, manifest), null, 2) + '\n');
    }
  }
  stdout.write(JSON.stringify(report, null, 2) + '\n');
  return core.exitCodeFor(report);
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    code => { process.exitCode = code; },
    err => {
      process.stderr.write('migrate-flat-files-to-pg: ' + err.message + '\n');
      process.exitCode = err.exitCode || EXIT.blocked;
    }
  );
}

module.exports = { main, parseCliArgs };
