'use strict';

// One-time flat-file -> Postgres importer core (ADR-0002 section 3). Pure of
// database concerns: all writes go through an injected target (see pg-target.js).
// Tenant ids are remapped ONLY through an operator-supplied mapping file; an id
// with no mapping entry is a blocker, never a guess.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { createTenantContext } = require('../tenant-scope');
const { toMicros, isMicros } = require('../money-math');
const { balanceOfMicros } = require('../wallet');

const REPORT_SCHEMA_VERSION = 1;
const EXIT = { ok: 0, drift: 1, blocked: 2, usage: 64 };
const RESERVED_DIRS = new Set(['migrations']);
const NEW_TENANT_ID = /^u-[a-z0-9_-]{0,40}-[0-9a-f]{10}$/;
const MICROS_PER_CENT = 10000;
const IDEM_MAX = 255;
const RUN_ID_MAX = 128;

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function isValidTenantId(name) {
  try {
    createTenantContext(name);
    return true;
  } catch (err) {
    return false;
  }
}

function loadMapping(mappingPath) {
  const result = { map: new Map(), path: mappingPath || null, errors: [] };
  if (!mappingPath) return result;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
  } catch (err) {
    throw new Error('tenant mapping file is unreadable (' + mappingPath + '): ' + err.message);
  }
  const tenants = parsed && parsed.tenants;
  if (tenants === null || typeof tenants !== 'object' || Array.isArray(tenants)) {
    throw new Error('tenant mapping file must be {"tenants": {"<old id>": "<new id>"}}');
  }
  const seenNew = new Map();
  for (const [oldId, newId] of Object.entries(tenants)) {
    if (typeof newId !== 'string' || !NEW_TENANT_ID.test(newId)) {
      result.errors.push({ file: mappingPath, lineNo: null, message: 'mapping for ' + oldId + ' is not a u-<slug>-<10hex> tenant id' });
      continue;
    }
    if (seenNew.has(newId)) {
      result.errors.push({ file: mappingPath, lineNo: null, message: 'mapping collision: ' + seenNew.get(newId) + ' and ' + oldId + ' both map to ' + newId });
      continue;
    }
    seenNew.set(newId, oldId);
    result.map.set(oldId, newId);
  }
  return result;
}

function discoverTenantDirs(runsDir) {
  const tenantDirs = [];
  const skipped = [];
  if (!fs.existsSync(runsDir)) return { tenantDirs, skipped };
  for (const name of fs.readdirSync(runsDir).sort()) {
    const dir = path.join(runsDir, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    if (RESERVED_DIRS.has(name)) continue;
    if (fs.existsSync(path.join(dir, 'snapshot.json'))) {
      skipped.push({ name, reason: 'run directory at top level' });
      continue;
    }
    if (!isValidTenantId(name)) {
      skipped.push({ name, reason: 'not a valid tenant slug' });
      continue;
    }
    tenantDirs.push({ tenantId: name, dir });
  }
  return { tenantDirs, skipped };
}

function readTenantStoreSource(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const bytes = fs.readFileSync(filePath);
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new Error('tenant store is corrupt (' + filePath + '): ' + err.message);
  }
  return {
    path: filePath,
    sha256: sha256Hex(bytes),
    byCustomer: parsed.byCustomer || {},
    tiers: parsed.tiers || {},
  };
}

function readLedgerSource(tenantId, dir) {
  const file = path.join(dir, 'ledger.jsonl');
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  const source = { tenantId, path: file, sha256: sha256Hex(bytes), bytes: bytes.length, entries: [], parseErrors: [] };
  bytes.toString('utf8').split('\n').forEach((raw, idx) => {
    const line = raw.replace(/\r$/, '');
    if (line.trim() === '') return;
    try {
      const row = JSON.parse(line);
      if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Error('row is not an object');
      source.entries.push({ lineNo: idx + 1, raw: line, row });
    } catch (err) {
      source.parseErrors.push({ lineNo: idx + 1, message: err.message });
    }
  });
  return source;
}

function readSnapshotSources(tenantId, dir) {
  const out = [];
  for (const runId of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, runId, 'snapshot.json');
    if (!fs.existsSync(file) || !fs.statSync(path.join(dir, runId)).isDirectory()) continue;
    const bytes = fs.readFileSync(file);
    const item = { tenantId, runId, path: file, sha256: sha256Hex(bytes), snapshot: null, parseError: null };
    try {
      item.snapshot = JSON.parse(bytes.toString('utf8'));
    } catch (err) {
      item.parseError = err.message;
    }
    out.push(item);
  }
  return out;
}

function hasWalletRows(entries) {
  return entries.some(e => Object.prototype.hasOwnProperty.call(e.row, 'kind'));
}

function readSources({ runsDir, tenantStorePath }) {
  const errors = [];
  const { tenantDirs, skipped } = discoverTenantDirs(runsDir);
  const legacyPath = path.join(runsDir, 'ledger.jsonl');
  if (fs.existsSync(legacyPath)) {
    const legacy = readLedgerSource(null, runsDir);
    if (legacy && hasWalletRows(legacy.entries)) {
      errors.push({ file: legacyPath, lineNo: null, message: 'untenanted ledger holds wallet rows; cannot attribute to a tenant' });
    }
  }
  const ledgers = [];
  const snapshots = [];
  for (const { tenantId, dir } of tenantDirs) {
    const ledger = readLedgerSource(tenantId, dir);
    if (ledger) ledgers.push(ledger);
    snapshots.push(...readSnapshotSources(tenantId, dir));
  }
  return {
    runsDir,
    skipped,
    errors,
    tenantStore: readTenantStoreSource(tenantStorePath),
    ledgers,
    snapshots,
  };
}

function optMicros(row, microsKeys, usdKey, { required, wholeCent }) {
  for (const k of microsKeys) {
    if (row[k] !== undefined && row[k] !== null) {
      if (!isMicros(row[k])) throw new Error(k + ' is not a safe integer');
      return row[k];
    }
  }
  if (row[usdKey] !== undefined && row[usdKey] !== null) {
    if (typeof row[usdKey] !== 'number' || !Number.isFinite(row[usdKey])) throw new Error(usdKey + ' is not a finite number');
    const micros = toMicros(row[usdKey]);
    if (wholeCent && micros % MICROS_PER_CENT !== 0) throw new Error('sub-cent amount in ' + usdKey + ': ' + row[usdKey]);
    return micros;
  }
  if (required) throw new Error('missing amount (' + microsKeys[0] + ' or ' + usdKey + ')');
  return null;
}

function optCount(value, name) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(name + ' must be a non-negative integer');
  return value;
}

function createdAtOf(row) {
  if (row.timestamp === undefined || row.timestamp === null) return null;
  const t = Date.parse(row.timestamp);
  if (typeof row.timestamp !== 'string' || Number.isNaN(t)) throw new Error('timestamp is not a valid date');
  return new Date(t).toISOString();
}

// Returns a record, or null for a zero-value row (balance-neutral; the pg
// schema requires amount_micros > 0).
function mapLedgerEntry(source, newTenantId, entry) {
  const { row, lineNo, raw } = entry;
  if (row.tenant_id !== undefined && row.tenant_id !== source.tenantId) {
    throw new Error('row tenant_id ' + JSON.stringify(row.tenant_id) + ' does not match directory ' + source.tenantId);
  }
  let idemKey = row.idem_key;
  let derivedKey = false;
  if (idemKey === undefined || idemKey === null || idemKey === '') {
    idemKey = 'flatfile:' + sha256Hex(source.tenantId + '\n' + lineNo + '\n' + raw);
    derivedKey = true;
  } else if (typeof idemKey !== 'string' || idemKey.length > IDEM_MAX) {
    throw new Error('idem_key must be a string of 1-' + IDEM_MAX + ' characters');
  }
  const base = {
    tenantId: newTenantId,
    sourceTenantId: source.tenantId,
    idemKey,
    derivedKey,
    sourceFile: source.path,
    sourceLine: lineNo,
    createdAt: createdAtOf(row),
    stripeRef: null,
    runId: null,
    provider: null,
    model: null,
    tokensIn: null,
    tokensOut: null,
    providerCostMicros: null,
    cumulativeCostMicros: null,
  };
  if (row.kind === 'credit') {
    const amount = optMicros(row, ['amount_micros'], 'amount_usd', { required: true, wholeCent: true });
    if (amount < 0) throw new Error('negative credit amount');
    if (amount === 0) return null;
    return { ...base, kind: 'credit', amountMicros: amount, stripeRef: row.stripe_ref || null };
  }
  if (row.kind === 'debit') {
    const amount = optMicros(row, ['marked_up_price_micros', 'marked_up_micros'], 'marked_up_price_usd', { required: true, wholeCent: true });
    if (amount < 0) throw new Error('negative debit amount');
    if (amount === 0) return null;
    const cost = optMicros(row, ['provider_cost_micros'], 'provider_cost_usd', { required: false, wholeCent: false });
    if (cost !== null && cost < 0) throw new Error('negative provider cost');
    const cumulative = optMicros(row, ['cumulative_cost_micros'], 'cumulative_cost_usd', { required: false, wholeCent: false });
    if (cumulative !== null && cumulative < 0) throw new Error('negative cumulative cost');
    return {
      ...base,
      kind: 'debit',
      amountMicros: amount,
      providerCostMicros: cost,
      cumulativeCostMicros: cumulative,
      runId: row.run_id || null,
      provider: row.provider || null,
      model: row.model || null,
      tokensIn: optCount(row.tokens_in, 'tokens_in'),
      tokensOut: optCount(row.tokens_out, 'tokens_out'),
    };
  }
  throw new Error('unknown ledger kind: ' + JSON.stringify(row.kind));
}

function isRunCostRecord(row) {
  return !Object.prototype.hasOwnProperty.call(row, 'kind') && Object.prototype.hasOwnProperty.call(row, 'outcome');
}

function planImport(sources, mapping) {
  const map = mapping ? mapping.map : new Map();
  const blockers = mapping ? [...mapping.errors] : [];
  const ledgerRecords = [];
  const unmapped = new Set();
  let skippedCostRows = 0;
  let skippedEventRows = 0;
  let skippedZeroRows = 0;

  const mapTenant = (oldId, file) => {
    const newId = map.get(oldId);
    if (newId === undefined && !unmapped.has(oldId + '|' + file)) {
      unmapped.add(oldId + '|' + file);
      blockers.push({ file, lineNo: null, message: 'no mapping for tenant ' + oldId + ' (supply it in the tenant mapping file; ids are never guessed)' });
    }
    return newId;
  };

  const seenKeys = new Set();
  for (const source of sources.ledgers) {
    for (const pe of source.parseErrors) {
      blockers.push({ file: source.path, lineNo: pe.lineNo, message: 'unparseable JSON: ' + pe.message });
    }
    if (source.entries.length === 0) continue;
    const newId = mapTenant(source.tenantId, source.path);
    for (const entry of source.entries) {
      if (isRunCostRecord(entry.row)) {
        skippedCostRows += 1;
        continue;
      }
      if (entry.row.kind === 'run') {
        skippedEventRows += 1;
        continue;
      }
      let rec;
      try {
        rec = mapLedgerEntry(source, newId, entry);
      } catch (err) {
        blockers.push({ file: source.path, lineNo: entry.lineNo, message: err.message });
        continue;
      }
      if (rec === null) {
        skippedZeroRows += 1;
        continue;
      }
      if (newId === undefined) continue;
      const k = newId + '\n' + rec.idemKey;
      if (seenKeys.has(k)) {
        blockers.push({ file: source.path, lineNo: entry.lineNo, message: 'duplicate idem_key ' + rec.idemKey + ' within tenant' });
        continue;
      }
      seenKeys.add(k);
      ledgerRecords.push(rec);
    }
  }

  const customers = [];
  const tiers = [];
  if (sources.tenantStore) {
    const store = sources.tenantStore;
    for (const [stripeCustomerId, oldId] of Object.entries(store.byCustomer)) {
      if (typeof oldId !== 'string' || !isValidTenantId(oldId)) {
        blockers.push({ file: store.path, lineNo: null, message: 'invalid tenant id for customer ' + stripeCustomerId });
        continue;
      }
      const newId = mapTenant(oldId, store.path);
      if (newId !== undefined) customers.push({ stripeCustomerId, tenantId: newId, sourceTenantId: oldId });
    }
    for (const [oldId, tier] of Object.entries(store.tiers)) {
      if (!isValidTenantId(oldId)) {
        blockers.push({ file: store.path, lineNo: null, message: 'invalid tenant id in tiers: ' + oldId });
        continue;
      }
      const newId = mapTenant(oldId, store.path);
      let updatedAt = null;
      if (tier && tier.updatedAt) {
        if (Number.isNaN(Date.parse(tier.updatedAt))) {
          blockers.push({ file: store.path, lineNo: null, message: 'tier updatedAt is not a valid date for ' + oldId });
          continue;
        }
        updatedAt = new Date(Date.parse(tier.updatedAt)).toISOString();
      }
      if (newId !== undefined) {
        tiers.push({
          tenantId: newId,
          sourceTenantId: oldId,
          status: (tier && tier.status) || null,
          priceId: (tier && tier.priceId) || null,
          updatedAt,
        });
      }
    }
  }

  const snapshots = [];
  for (const s of sources.snapshots) {
    if (s.parseError) {
      blockers.push({ file: s.path, lineNo: null, message: 'unparseable snapshot JSON: ' + s.parseError });
      continue;
    }
    const newId = mapTenant(s.tenantId, s.path);
    const snap = s.snapshot;
    if (s.runId.length > RUN_ID_MAX) {
      blockers.push({ file: s.path, lineNo: null, message: 'run id longer than ' + RUN_ID_MAX });
      continue;
    }
    if (snap === null || typeof snap !== 'object' || typeof snap.state !== 'string' || snap.state.length === 0) {
      blockers.push({ file: s.path, lineNo: null, message: 'snapshot has no state' });
      continue;
    }
    let totalCostMicros = 0;
    try {
      if (snap.totalCostUsd !== undefined && snap.totalCostUsd !== null) {
        if (typeof snap.totalCostUsd !== 'number' || snap.totalCostUsd < 0) throw new Error('totalCostUsd must be a non-negative number');
        totalCostMicros = toMicros(snap.totalCostUsd);
      }
    } catch (err) {
      blockers.push({ file: s.path, lineNo: null, message: err.message });
      continue;
    }
    if (newId !== undefined) {
      snapshots.push({ tenantId: newId, sourceTenantId: s.tenantId, runId: s.runId, state: snap.state, totalCostMicros, snapshot: snap });
    }
  }

  const usedOld = new Set([
    ...sources.ledgers.filter(l => l.entries.length > 0).map(l => l.tenantId),
    ...sources.snapshots.map(s => s.tenantId),
    ...customers.map(c => c.sourceTenantId),
    ...tiers.map(t => t.sourceTenantId),
  ]);
  const unusedMappings = [...map.keys()].filter(k => !usedOld.has(k)).sort();

  return {
    blockers,
    ledgerRecords,
    skippedCostRows,
    skippedEventRows,
    skippedZeroRows,
    customers,
    tiers,
    snapshots,
    unusedMappings,
    sourceCounts: {
      ledger_files: sources.ledgers.length,
      snapshot_files: sources.snapshots.length,
      tenant_store_files: sources.tenantStore ? 1 : 0,
    },
  };
}

function signed(rec) {
  return rec.kind === 'credit' ? rec.amountMicros : -rec.amountMicros;
}

function beforeBalancesMicros(plan) {
  const out = new Map();
  for (const r of plan.ledgerRecords) {
    out.set(r.tenantId, (out.get(r.tenantId) || 0) + signed(r));
  }
  return out;
}

function tenantIdsOf(plan) {
  const ids = new Set();
  for (const r of plan.ledgerRecords) ids.add(r.tenantId);
  for (const c of plan.customers) ids.add(c.tenantId);
  for (const t of plan.tiers) ids.add(t.tenantId);
  for (const s of plan.snapshots) ids.add(s.tenantId);
  return [...ids].sort();
}

function ledgerKeysOf(plan) {
  return plan.ledgerRecords.map(r => ({ tenantId: r.tenantId, idemKey: r.idemKey }));
}

// Legacy balance computed by the production wallet fold over the OLD tenant
// directory; compared to the planned fold to prove the importer agrees with it.
function legacyWalletMicros(runsDir, oldTenantId) {
  return balanceOfMicros(runsDir, createTenantContext(oldTenantId));
}

function legacyBalances(runsDir, plan) {
  const out = new Map();
  const olds = new Map();
  for (const r of plan.ledgerRecords) olds.set(r.tenantId, r.sourceTenantId);
  for (const [newId, oldId] of olds) out.set(newId, legacyWalletMicros(runsDir, oldId));
  return out;
}

// Append-only guard for ledger files: a file imported before may only have
// grown; edited-in-place or truncated files change the derived idem keys and
// would double-insert.
function buildManifest(sources, previous) {
  const files = { ...((previous && previous.files) || {}) };
  for (const l of sources.ledgers) {
    files[path.resolve(l.path)] = { bytes: l.bytes, sha256: l.sha256 };
  }
  return { schema_version: 1, files };
}

function checkManifest(manifest, sources) {
  const blockers = [];
  if (!manifest || !manifest.files) return blockers;
  for (const l of sources.ledgers) {
    const prev = manifest.files[path.resolve(l.path)];
    if (!prev) continue;
    const bytes = fs.readFileSync(l.path);
    if (bytes.length < prev.bytes) {
      blockers.push({ file: l.path, lineNo: null, message: 'ledger shrank since previous import (' + prev.bytes + ' -> ' + bytes.length + ' bytes); freeze the flat files and re-run' });
    } else if (sha256Hex(bytes.subarray(0, prev.bytes)) !== prev.sha256) {
      blockers.push({ file: l.path, lineNo: null, message: 'source changed since previous import (existing bytes were edited, not appended)' });
    }
  }
  return blockers;
}

async function previewImport(target, plan) {
  const present = await target.countExisting(ledgerKeysOf(plan));
  return {
    ledger_to_insert: plan.ledgerRecords.length - present,
    ledger_already_present: present,
  };
}

async function applyImport(target, plan) {
  return target.withTransaction(async tx => {
    const counts = { ledger_inserted: 0, ledger_existing: 0, customers: 0, tiers: 0, snapshots: 0 };
    for (const id of tenantIdsOf(plan)) await tx.ensureTenant(id);
    for (const rec of plan.ledgerRecords) {
      const outcome = await tx.insertLedgerIfAbsent(rec);
      if (outcome === 'inserted') counts.ledger_inserted += 1;
      else counts.ledger_existing += 1;
    }
    for (const c of plan.customers) {
      await tx.linkCustomer(c);
      counts.customers += 1;
    }
    for (const t of plan.tiers) {
      if (await tx.applyTier(t)) counts.tiers += 1;
    }
    for (const s of plan.snapshots) {
      if (await tx.insertRunIfAbsent(s)) counts.snapshots += 1;
    }
    return counts;
  });
}

function buildReport(input) {
  const { mode, generatedAt, sources, plan, blockers, beforeMicros, afterMicros, legacyMicrosByTenant, writeCounts, mappingPath } = input;

  const tenants = tenantIdsOf(plan).map(tenantId => {
    const before = beforeMicros.get(tenantId) || 0;
    const after = afterMicros ? (afterMicros.get(tenantId) || 0) : null;
    const drift = after === null ? null : after - before;
    const legacy = legacyMicrosByTenant.get(tenantId);
    const legacyMatches = legacy === undefined ? null : legacy === before;
    let status = 'ok';
    if (mode === 'dry-run') status = 'planned';
    else if (after === null) status = 'blocked';
    else if (drift !== 0) status = 'drift';
    else if (legacyMatches === false) status = 'legacy-mismatch';
    const rec = plan.ledgerRecords.find(r => r.tenantId === tenantId);
    return {
      tenant_id: tenantId,
      source_tenant_id: rec ? rec.sourceTenantId : null,
      ledger_records: plan.ledgerRecords.filter(r => r.tenantId === tenantId).length,
      before_micros: before,
      after_micros: after,
      drift_micros: drift,
      legacy_wallet_micros: legacy === undefined ? null : legacy,
      legacy_wallet_matches: legacyMatches,
      status,
    };
  });

  const driftTenants = tenants.filter(t => t.drift_micros !== null && t.drift_micros !== 0).map(t => t.tenant_id);
  const legacyMismatch = tenants.filter(t => t.legacy_wallet_matches === false).map(t => t.tenant_id);
  const maxAbs = tenants.reduce((m, t) => Math.max(m, Math.abs(t.drift_micros || 0)), 0);
  const passed = blockers.length === 0 && (
    mode === 'dry-run' ||
    (afterMicros !== null && driftTenants.length === 0 && legacyMismatch.length === 0)
  );

  return {
    schema_version: REPORT_SCHEMA_VERSION,
    mode,
    generated_at: generatedAt,
    money_unit: 'micro_usd',
    inputs: {
      runs_dir: sources.runsDir,
      tenant_store: sources.tenantStore ? sources.tenantStore.path : null,
      tenant_mapping: mappingPath || null,
      ledger_files: sources.ledgers.length,
      snapshot_files: sources.snapshots.length,
    },
    tenants,
    write: writeCounts || null,
    summary: {
      tenant_count: tenants.length,
      ledger_records: plan.ledgerRecords.length,
      customers: plan.customers.length,
      tiers: plan.tiers.length,
      snapshots: plan.snapshots.length,
      skipped_cost_rows: plan.skippedCostRows,
      skipped_event_rows: plan.skippedEventRows,
      skipped_zero_rows: plan.skippedZeroRows,
      skipped_dirs: sources.skipped,
      unused_mappings: plan.unusedMappings,
      blockers,
      drift_tenants: driftTenants,
      legacy_mismatch_tenants: legacyMismatch,
      max_abs_drift_micros: maxAbs,
      passed,
    },
  };
}

function exitCodeFor(report) {
  if (report.summary.blockers.length > 0) return EXIT.blocked;
  if (!report.summary.passed) return EXIT.drift;
  return EXIT.ok;
}

module.exports = {
  REPORT_SCHEMA_VERSION,
  EXIT,
  NEW_TENANT_ID,
  sha256Hex,
  loadMapping,
  readSources,
  planImport,
  beforeBalancesMicros,
  tenantIdsOf,
  ledgerKeysOf,
  legacyWalletMicros,
  legacyBalances,
  buildManifest,
  checkManifest,
  previewImport,
  applyImport,
  buildReport,
  exitCodeFor,
};
