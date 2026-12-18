'use strict';

const fs = require('fs');
const path = require('path');
const { makeTempRoot, writeFixture, makeFakeTarget, EXPECTED_BEFORE } = require('./helpers/flat-file-fixture');
const core = require('../migration/flat-file-migration');

const { readSources, planImport, loadMapping, beforeBalancesMicros, buildReport, exitCodeFor, EXIT } = core;

describe('flat-file migration core', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const sources = () => readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
  const plan = () => planImport(sources(), loadMapping(fx.mapping));
  const appendRows = rows => fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), rows.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n');

  describe('readSources', () => {
    test('discovers tenant ledger, snapshot and tenant store', () => {
      const s = sources();
      expect(s.ledgers).toHaveLength(1);
      expect(s.ledgers[0].entries.map(e => e.lineNo)).toEqual([1, 2, 3, 4]);
      expect(s.snapshots.map(x => x.runId)).toEqual(['run-1']);
      expect(s.tenantStore.byCustomer).toEqual({ cus_1: 'tenant-a' });
      expect(s.errors).toEqual([]);
    });

    test('skips top-level run dirs and invalid slugs, ignores the migrations dir', () => {
      fs.mkdirSync(path.join(fx.runs, 'run-9'));
      fs.writeFileSync(path.join(fx.runs, 'run-9', 'snapshot.json'), '{}');
      fs.mkdirSync(path.join(fx.runs, 'Bad Name!'));
      fs.mkdirSync(path.join(fx.runs, 'migrations'));
      expect(sources().skipped.map(x => x.name).sort()).toEqual(['Bad Name!', 'run-9']);
    });

    test('flags an untenanted top-level ledger with wallet rows, ignores cost-only', () => {
      fs.writeFileSync(path.join(fx.runs, 'ledger.jsonl'), JSON.stringify({ outcome: 'complete', totalUsd: 0.5 }) + '\n');
      expect(sources().errors).toEqual([]);
      fs.writeFileSync(path.join(fx.runs, 'ledger.jsonl'), JSON.stringify({ kind: 'credit', amount_usd: 1 }) + '\n');
      expect(sources().errors).toHaveLength(1);
    });

    test('fails closed on a corrupt tenant store; null when absent', () => {
      expect(readSources({ runsDir: fx.runs, tenantStorePath: path.join(fx.root, 'nope.json') }).tenantStore).toBeNull();
      fs.writeFileSync(fx.tenantStore, '{broken');
      expect(() => sources()).toThrow(/tenant store is corrupt/);
    });
  });

  describe('tenant mapping', () => {
    test('rejects an id that is not u-<slug>-<10hex>, and collisions', () => {
      fs.writeFileSync(fx.mapping, JSON.stringify({ tenants: { a: 'bad-id', b: 'u-x-0123456789', c: 'u-x-0123456789' } }));
      const m = loadMapping(fx.mapping);
      expect(m.errors.map(e => e.message)).toEqual([
        expect.stringMatching(/mapping for a is not/),
        expect.stringMatching(/collision/),
      ]);
    });

    test('without a mapping every tenant with data is a blocker and nothing is planned', () => {
      const p = planImport(sources(), loadMapping(null));
      expect(p.ledgerRecords).toEqual([]);
      expect(p.customers).toEqual([]);
      expect(p.blockers.length).toBeGreaterThan(0);
      expect(p.blockers.every(b => /no mapping for tenant tenant-a/.test(b.message))).toBe(true);
    });

    test('a tenant missing from the mapping is never guessed', () => {
      fs.writeFileSync(fx.mapping, JSON.stringify({ tenants: { other: 'u-o-0123456789' } }));
      const p = plan();
      expect(p.ledgerRecords).toEqual([]);
      expect(p.blockers.some(b => /no mapping for tenant tenant-a/.test(b.message))).toBe(true);
      expect(p.unusedMappings).toEqual(['other']);
    });

    test('malformed mapping file throws', () => {
      fs.writeFileSync(fx.mapping, '[]');
      expect(() => loadMapping(fx.mapping)).toThrow(/must be/);
    });
  });

  describe('planImport', () => {
    test('maps legacy USD and micros rows to positive micros under the new tenant id', () => {
      const p = plan();
      expect(p.blockers).toEqual([]);
      expect(p.ledgerRecords.map(r => [r.kind, r.amountMicros, r.tenantId, r.sourceTenantId])).toEqual([
        ['credit', 10000000, fx.newId, 'tenant-a'],
        ['debit', 30000, fx.newId, 'tenant-a'],
        ['credit', 5000000, fx.newId, 'tenant-a'],
        ['debit', 1500000, fx.newId, 'tenant-a'],
      ]);
      expect(p.ledgerRecords[0]).toMatchObject({ idemKey: 'evt-1', stripeRef: 'ch_1', derivedKey: false });
      expect(p.ledgerRecords[1]).toMatchObject({ derivedKey: true, providerCostMicros: 20000, runId: 'run-1', provider: 'claude', tokensIn: 100 });
      expect(p.ledgerRecords[1].idemKey).toMatch(/^flatfile:[0-9a-f]{64}$/);
      expect(p.ledgerRecords[3]).toMatchObject({ idemKey: 'run-2:qa:1', cumulativeCostMicros: 1300000 });
      expect(p.customers).toEqual([{ stripeCustomerId: 'cus_1', tenantId: fx.newId, sourceTenantId: 'tenant-a' }]);
      expect(p.tiers[0]).toMatchObject({ tenantId: fx.newId, status: 'active', priceId: 'price_1', updatedAt: '2026-12-02T00:00:00.000Z' });
      expect(p.snapshots[0]).toMatchObject({ tenantId: fx.newId, runId: 'run-1', state: 'PHASE_COMPLETE', totalCostMicros: 20000 });
    });

    test('derived keys are stable across re-reads', () => {
      expect(plan().ledgerRecords[1].idemKey).toBe(plan().ledgerRecords[1].idemKey);
    });

    test('skips cost records, run events and zero rows, with counts', () => {
      appendRows([{ outcome: 'complete', totalUsd: 0.5 }, { kind: 'run', run_id: 'r', status: 's' }, { kind: 'debit', marked_up_price_micros: 0, idem_key: 'z' }]);
      const p = plan();
      expect([p.skippedCostRows, p.skippedEventRows, p.skippedZeroRows]).toEqual([1, 1, 1]);
      expect(p.blockers).toEqual([]);
      expect(p.ledgerRecords).toHaveLength(4);
    });

    test('blocks unknown kinds, sub-cent USD, negatives, tenant mismatch, duplicate keys, bad JSON', () => {
      appendRows([
        { kind: 'refund', amount_usd: 1 },
        { kind: 'credit', amount_usd: 0.001 },
        { kind: 'credit', amount_usd: 1, tenant_id: 'tenant-b' },
        { kind: 'credit', amount_micros: -5, idem_key: 'neg' },
        { kind: 'credit', amount_micros: 10, idem_key: 'evt-1' },
        '{oops',
      ]);
      const p = plan();
      const by = n => p.blockers.find(b => b.lineNo === n).message;
      expect(by(5)).toMatch(/unknown ledger kind/);
      expect(by(6)).toMatch(/sub-cent/);
      expect(by(7)).toMatch(/does not match directory/);
      expect(by(8)).toMatch(/negative credit/);
      expect(by(9)).toMatch(/duplicate idem_key evt-1/);
      expect(by(10)).toMatch(/unparseable JSON/);
    });

    test('blocks a customer pointing at an invalid tenant id and snapshots without state', () => {
      fs.writeFileSync(fx.tenantStore, JSON.stringify({ byCustomer: { cus_9: 'Bad Name!' }, tiers: {} }));
      fs.writeFileSync(path.join(fx.tenantDir, 'run-1', 'snapshot.json'), JSON.stringify({ runId: 'run-1' }));
      const p = plan();
      expect(p.blockers.some(b => /invalid tenant id for customer cus_9/.test(b.message))).toBe(true);
      expect(p.blockers.some(b => /snapshot has no state/.test(b.message))).toBe(true);
    });
  });

  describe('balances', () => {
    test('before balance folds signed micros and equals the legacy wallet fold', () => {
      const p = plan();
      expect(beforeBalancesMicros(p).get(fx.newId)).toBe(EXPECTED_BEFORE);
      expect(core.legacyBalances(fx.runs, p).get(fx.newId)).toBe(EXPECTED_BEFORE);
    });
  });

  describe('apply, idempotency and manifest', () => {
    test('first apply inserts everything; second inserts nothing new', async () => {
      const t = makeFakeTarget();
      const first = await core.applyImport(t, plan());
      expect(first).toEqual({ ledger_inserted: 4, ledger_existing: 0, customers: 1, tiers: 1, snapshots: 1 });
      const second = await core.applyImport(t, plan());
      expect(second).toMatchObject({ ledger_inserted: 0, ledger_existing: 4, snapshots: 0 });
      expect(t._state.ledgerRows.size).toBe(4);
    });

    test('preview never writes and counts present rows', async () => {
      const t = makeFakeTarget();
      expect(await core.previewImport(t, plan())).toEqual({ ledger_to_insert: 4, ledger_already_present: 0 });
      expect(t._state.writes).toBe(0);
      await core.applyImport(t, plan());
      expect(await core.previewImport(t, plan())).toEqual({ ledger_to_insert: 0, ledger_already_present: 4 });
    });

    test('manifest allows an appended ledger but blocks edited-in-place and truncated ones', () => {
      const manifest = core.buildManifest(sources());
      expect(core.checkManifest(manifest, sources())).toEqual([]);
      appendRows([{ kind: 'credit', amount_usd: 1 }]);
      expect(core.checkManifest(manifest, sources())).toEqual([]);
      const file = path.join(fx.tenantDir, 'ledger.jsonl');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"ch_1"', '"ch_X"'));
      expect(core.checkManifest(manifest, sources())[0].message).toMatch(/edited, not appended/);
      fs.writeFileSync(file, '');
      expect(core.checkManifest(manifest, sources())[0].message).toMatch(/shrank/);
    });
  });

  describe('report and exit codes', () => {
    const inputs = () => {
      const s = sources();
      const p = planImport(s, loadMapping(fx.mapping));
      return {
        sources: s, plan: p, blockers: [...s.errors, ...p.blockers],
        beforeMicros: beforeBalancesMicros(p), legacyMicrosByTenant: core.legacyBalances(fx.runs, p),
        generatedAt: 'T', mappingPath: fx.mapping,
      };
    };

    test('dry-run is planned, has no after or drift, exits 0', () => {
      const r = buildReport({ ...inputs(), mode: 'dry-run', afterMicros: null, writeCounts: null });
      expect(r.tenants[0]).toMatchObject({ tenant_id: fx.newId, source_tenant_id: 'tenant-a', before_micros: EXPECTED_BEFORE, after_micros: null, status: 'planned', legacy_wallet_matches: true });
      expect(exitCodeFor(r)).toBe(EXIT.ok);
    });

    test('zero drift passes; drift in either direction exits 1; legacy mismatch exits 1', () => {
      const ok = buildReport({ ...inputs(), mode: 'apply', afterMicros: new Map([[fx.newId, EXPECTED_BEFORE]]), writeCounts: {} });
      expect(ok.tenants[0]).toMatchObject({ drift_micros: 0, status: 'ok' });
      expect(exitCodeFor(ok)).toBe(EXIT.ok);
      const bad = buildReport({ ...inputs(), mode: 'apply', afterMicros: new Map([[fx.newId, EXPECTED_BEFORE - 10]]), writeCounts: {} });
      expect(bad.tenants[0]).toMatchObject({ drift_micros: -10, status: 'drift' });
      expect(bad.summary.max_abs_drift_micros).toBe(10);
      expect(exitCodeFor(bad)).toBe(EXIT.drift);
      const i = inputs();
      i.legacyMicrosByTenant = new Map([[fx.newId, EXPECTED_BEFORE + 10000]]);
      const lm = buildReport({ ...i, mode: 'apply', afterMicros: new Map([[fx.newId, EXPECTED_BEFORE]]), writeCounts: {} });
      expect(lm.tenants[0].status).toBe('legacy-mismatch');
      expect(exitCodeFor(lm)).toBe(EXIT.drift);
    });

    test('blockers exit 2 even in dry-run; apply without after reading is blocked', () => {
      const i = inputs();
      i.blockers = [{ file: 'x', lineNo: 9, message: 'm' }];
      expect(exitCodeFor(buildReport({ ...i, mode: 'dry-run', afterMicros: null, writeCounts: null }))).toBe(EXIT.blocked);
      const r = buildReport({ ...inputs(), mode: 'apply', afterMicros: null, writeCounts: null });
      expect(r.tenants[0].status).toBe('blocked');
      expect(r.summary.passed).toBe(false);
    });

    test('a store that mis-sums reports drift end to end', async () => {
      const t = makeFakeTarget();
      t._state.sumDelta = 30000;
      const i = inputs();
      await core.applyImport(t, i.plan);
      const after = await t.sumMicrosByKeys(core.ledgerKeysOf(i.plan));
      const r = buildReport({ ...i, mode: 'apply', afterMicros: after, writeCounts: {} });
      expect(r.tenants[0]).toMatchObject({ drift_micros: 30000, status: 'drift' });
      expect(exitCodeFor(r)).toBe(EXIT.drift);
    });
  });
});
