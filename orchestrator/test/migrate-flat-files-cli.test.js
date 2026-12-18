'use strict';

const fs = require('fs');
const path = require('path');
const { makeTempRoot, writeFixture, makeFakeTarget, EXPECTED_BEFORE } = require('./helpers/flat-file-fixture');
const { main, parseCliArgs } = require('../../scripts/migrate-flat-files-to-pg');

function capture() {
  const chunks = [];
  return { write: s => { chunks.push(s); return true; }, text: () => chunks.join('') };
}

const FIXED = { now: () => new Date('2026-12-17T00:00:00.000Z'), env: {} };

describe('parseCliArgs', () => {
  test('defaults to dry-run with store and manifest next to runs dir', () => {
    const o = parseCliArgs(['--runs-dir', '/x/runs'], {});
    expect(o.mode).toBe('dry-run');
    expect(o.tenantStore).toBe(path.join('/x/runs', 'tenant-store.json'));
    expect(o.databaseUrl).toBeNull();
  });

  test('rejects unknown flags and missing values with exitCode 64', () => {
    expect(() => parseCliArgs(['--nope'], {})).toThrow(expect.objectContaining({ exitCode: 64 }));
    expect(() => parseCliArgs(['--mapping'], {})).toThrow(expect.objectContaining({ exitCode: 64 }));
  });
});

describe('main', () => {
  let fx;
  let args;
  beforeEach(() => {
    fx = writeFixture(makeTempRoot('flatmig-cli-'));
    args = ['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--mapping', fx.mapping];
  });
  const withDb = extra => [...args, '--database-url', 'postgres://fake', ...extra];

  test('dry-run without a database prints the plan, writes no files, exits 0', async () => {
    const out = capture();
    expect(await main(args, { ...FIXED, stdout: out })).toBe(0);
    const report = JSON.parse(out.text());
    expect(report.mode).toBe('dry-run');
    expect(report.tenants[0]).toMatchObject({ tenant_id: fx.newId, before_micros: EXPECTED_BEFORE, status: 'planned' });
    expect(fs.existsSync(path.join(fx.runs, 'migrations'))).toBe(false);
  });

  test('without a mapping file the run is blocked (exit 2) and nothing is guessed', async () => {
    const out = capture();
    const code = await main(['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore], { ...FIXED, stdout: out });
    expect(code).toBe(2);
    expect(JSON.parse(out.text()).tenants).toEqual([]);
  });

  test('dry-run with a database previews without writing', async () => {
    const t = makeFakeTarget();
    const out = capture();
    const code = await main(withDb([]), { ...FIXED, stdout: out, createTarget: async () => t });
    expect(code).toBe(0);
    expect(JSON.parse(out.text()).write).toEqual({ ledger_to_insert: 4, ledger_already_present: 0 });
    expect(t._state.writes).toBe(0);
  });

  test('apply writes report and manifest, reconciles to zero drift, exits 0', async () => {
    const t = makeFakeTarget();
    const reportPath = path.join(fx.root, 'report.json');
    const code = await main(withDb(['--apply', '--report', reportPath]), { ...FIXED, stdout: capture(), createTarget: async () => t });
    expect(code).toBe(0);
    const saved = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(saved.tenants[0]).toMatchObject({ after_micros: EXPECTED_BEFORE, drift_micros: 0, status: 'ok' });
    expect(saved.write.ledger_inserted).toBe(4);
    expect(fs.existsSync(path.join(fx.runs, 'migrations', 'flat-file-manifest.json'))).toBe(true);
  });

  test('apply twice is idempotent and an appended row imports only the new row', async () => {
    const t = makeFakeTarget();
    const reportPath = path.join(fx.root, 'report.json');
    const a = withDb(['--apply', '--report', reportPath]);
    const deps = () => ({ ...FIXED, stdout: capture(), createTarget: async () => t });
    await main(a, deps());
    expect(await main(a, deps())).toBe(0);
    expect(JSON.parse(fs.readFileSync(reportPath, 'utf8')).write).toMatchObject({ ledger_inserted: 0, ledger_existing: 4 });
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), JSON.stringify({ kind: 'credit', amount_micros: 1000000, idem_key: 'evt-3', tenant_id: 'tenant-a' }) + '\n');
    expect(await main(a, deps())).toBe(0);
    expect(JSON.parse(fs.readFileSync(reportPath, 'utf8')).write).toMatchObject({ ledger_inserted: 1, ledger_existing: 4 });
  });

  test('apply on an edited-in-place ledger writes nothing and exits 2', async () => {
    const t = makeFakeTarget();
    const reportPath = path.join(fx.root, 'report.json');
    const a = withDb(['--apply', '--report', reportPath]);
    await main(a, { ...FIXED, stdout: capture(), createTarget: async () => t });
    const file = path.join(fx.tenantDir, 'ledger.jsonl');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"ch_1"', '"ch_X"'));
    const writes = t._state.writes;
    expect(await main(a, { ...FIXED, stdout: capture(), createTarget: async () => t })).toBe(2);
    expect(t._state.writes).toBe(writes);
    expect(JSON.parse(fs.readFileSync(reportPath, 'utf8')).summary.blockers[0].message).toMatch(/source changed/);
  });

  test('apply without a database URL is a usage error (exit 64)', async () => {
    await expect(main([...args, '--apply'], { ...FIXED, stdout: capture() })).rejects.toMatchObject({ exitCode: 64 });
  });
});
