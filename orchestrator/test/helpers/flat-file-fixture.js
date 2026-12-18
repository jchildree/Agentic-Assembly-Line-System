'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const NEW_ID = 'u-alice-0123456789';

function makeTempRoot(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const LEDGER_ROWS = [
  { timestamp: '2026-12-01T00:00:00.000Z', kind: 'credit', amount_usd: 10, stripe_ref: 'ch_1', idem_key: 'evt-1', tenant_id: 'tenant-a' },
  { timestamp: '2026-12-01T00:01:00.000Z', kind: 'debit', provider: 'claude', model: 'm', tokens_in: 100, tokens_out: 50, provider_cost_usd: 0.02, marked_up_price_usd: 0.03, run_id: 'run-1', tenant_id: 'tenant-a' },
  { timestamp: '2026-12-02T00:00:00.000Z', kind: 'credit', amount_micros: 5000000, stripe_ref: 'ch_2', idem_key: 'evt-2', tenant_id: 'tenant-a' },
  { timestamp: '2026-12-02T00:01:00.000Z', kind: 'debit', provider: 'openai', model: 'g', tokens_in: 10, tokens_out: 5, provider_cost_micros: 1300000, cumulative_cost_micros: 1300000, marked_up_price_micros: 1500000, marked_up_micros: 1500000, run_id: 'run-2', idem_key: 'run-2:qa:1', tenant_id: 'tenant-a' },
];
const EXPECTED_BEFORE = 10000000 - 30000 + 5000000 - 1500000;

function writeFixture(root) {
  const runs = path.join(root, 'runs');
  const tenantDir = path.join(runs, 'tenant-a');
  fs.mkdirSync(path.join(tenantDir, 'run-1'), { recursive: true });
  fs.writeFileSync(path.join(tenantDir, 'ledger.jsonl'), LEDGER_ROWS.map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(tenantDir, 'run-1', 'snapshot.json'), JSON.stringify({ runId: 'run-1', state: 'PHASE_COMPLETE', totalCostUsd: 0.02 }, null, 2));
  const tenantStore = path.join(root, 'tenant-store.json');
  fs.writeFileSync(tenantStore, JSON.stringify({
    byCustomer: { cus_1: 'tenant-a' },
    tiers: { 'tenant-a': { status: 'active', priceId: 'price_1', updatedAt: '2026-12-02T00:00:00.000Z' } },
  }, null, 2));
  const mapping = path.join(root, 'mapping.json');
  fs.writeFileSync(mapping, JSON.stringify({ tenants: { 'tenant-a': NEW_ID } }));
  return { root, runs, tenantStore, tenantDir, mapping, newId: NEW_ID };
}

function makeFakeTarget() {
  const ledgerRows = new Map();
  const customers = new Map();
  const tiers = new Map();
  const runs = new Map();
  const tenants = new Set();
  const state = { ledgerRows, customers, tiers, runs, tenants, sumDelta: 0, writes: 0 };
  const tx = {
    ensureTenant: async id => { state.writes += 1; tenants.add(id); },
    insertLedgerIfAbsent: async rec => {
      state.writes += 1;
      const k = rec.tenantId + '|' + rec.idemKey;
      if (ledgerRows.has(k)) return 'existing';
      ledgerRows.set(k, rec);
      return 'inserted';
    },
    linkCustomer: async c => {
      state.writes += 1;
      const prev = customers.get(c.stripeCustomerId);
      if (prev && prev.tenantId !== c.tenantId) throw new Error('refusing to rebind');
      customers.set(c.stripeCustomerId, c);
    },
    applyTier: async t => { state.writes += 1; tiers.set(t.tenantId, t); return true; },
    insertRunIfAbsent: async s => {
      state.writes += 1;
      const k = s.tenantId + '|' + s.runId;
      if (runs.has(k)) return false;
      runs.set(k, s);
      return true;
    },
  };
  return {
    assertSchema: async () => {},
    countExisting: async keys => keys.filter(k => ledgerRows.has(k.tenantId + '|' + k.idemKey)).length,
    sumMicrosByKeys: async keys => {
      const out = new Map();
      for (const k of keys) {
        const rec = ledgerRows.get(k.tenantId + '|' + k.idemKey);
        if (!rec) continue;
        out.set(rec.tenantId, (out.get(rec.tenantId) || 0) + (rec.kind === 'credit' ? rec.amountMicros : -rec.amountMicros));
      }
      if (state.sumDelta && out.size) {
        const first = [...out.keys()][0];
        out.set(first, out.get(first) + state.sumDelta);
      }
      return out;
    },
    withTransaction: async fn => fn(tx),
    close: async () => {},
    _state: state,
  };
}

module.exports = { makeTempRoot, writeFixture, makeFakeTarget, LEDGER_ROWS, EXPECTED_BEFORE, NEW_ID };
