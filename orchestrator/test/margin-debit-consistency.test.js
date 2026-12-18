'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { CostTracker } = require('../cost-tracker');
const { toMicros, applyMargin } = require('../money-math');
const { debitWallet, balanceOf, balanceOfMicros } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');
const { createTenantContext } = require('../tenant-scope');
const { subPriceFloorMicros, meetsSubPriceFloor, includedQuotaGuardHolds } = require('../economics');

const PHASES = [
  { agent: 'input-ai', usd: 0.075 },
  { agent: 'build-ai', usd: 0.003 },
  { agent: 'qa-ai', usd: 0.0123457 },
];

function withTenant(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-debit-'));
  try {
    return fn(dir, createTenantContext('tenant-margin'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Mirrors orchestrator/index.js: capture prior total, accrue the phase, debit the delta.
function runPhases(cost, dir, tenant, phases, margin) {
  let ordinal = 0;
  for (const p of phases) {
    const priorCostMicros = cost.totalMicros();
    cost.addRaw(p.agent, toMicros(p.usd));
    const agentCostMicros = cost.totalMicros() - priorCostMicros;
    debitWallet(dir, tenant, {
      idemKey: 'run-1:' + p.agent + ':' + (++ordinal), provider: 'anthropic', model: 'm', tokensIn: 1, tokensOut: 1,
      providerCostMicros: agentCostMicros, priorCumulativeMicros: priorCostMicros, runId: 'run-1',
    }, margin);
  }
}

const debitsOf = (dir, tenant) => readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');

describe('cost -> margin -> debit consistency', () => {
  test('summed debits equal applyMargin of the CostTracker run total (1.15 and 1.37)', () => {
    for (const margin of [1.15, 1.37]) {
      withTenant((dir, tenant) => {
        const cost = new CostTracker(5);
        runPhases(cost, dir, tenant, PHASES, margin);
        const report = cost.report();
        const debitSum = debitsOf(dir, tenant).reduce((a, r) => a + r.marked_up_price_micros, 0);
        expect(report.total_micros).toBe(toMicros(0.075) + toMicros(0.003) + toMicros(0.0123457));
        expect(debitSum).toBe(applyMargin(report.total_micros, margin));
        expect(balanceOfMicros(dir, tenant)).toBe(-debitSum);
        expect(balanceOf(dir, tenant)).toBeCloseTo(-debitSum / 1e6, 2);
      });
    }
  });

  test('ledger provider cost and lanes both sum to the report total', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      runPhases(cost, dir, tenant, PHASES, 1.15);
      const report = cost.report();
      expect(debitsOf(dir, tenant).reduce((a, r) => a + r.provider_cost_micros, 0)).toBe(report.total_micros);
      expect(Object.values(report.lanes_micros).reduce((a, b) => a + b, 0)).toBe(report.total_micros);
    });
  });

  test('pre-abort spend is accrued but never re-debited on resume', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      cost.addRaw('_preabort', toMicros(2));
      const pre = cost.totalMicros();
      runPhases(cost, dir, tenant, [{ agent: 'build-ai', usd: 0.5 }], 1.5);
      const debits = debitsOf(dir, tenant);
      expect(debits[0].marked_up_price_micros).toBe(applyMargin(pre + 500000, 1.5) - applyMargin(pre, 1.5));
      expect(debits[0].marked_up_price_micros).toBe(750000);
    });
  });

  test('economics guards read the same micro total the tracker reports', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      runPhases(cost, dir, tenant, PHASES, 1.15);
      const total = cost.report().total_micros;
      const infra = 1000000;
      expect(includedQuotaGuardHolds({ subPriceMicros: total + infra + 1, includedRuns: 1, maxRunCostMicros: total, infraPerUserMicros: infra })).toBe(true);
      expect(includedQuotaGuardHolds({ subPriceMicros: total + infra, includedRuns: 1, maxRunCostMicros: total, infraPerUserMicros: infra })).toBe(false);
      expect(subPriceFloorMicros({ monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(total);
      expect(meetsSubPriceFloor(total, { monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(true);
      expect(meetsSubPriceFloor(total - 1, { monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(false);
    });
  });

  test('cap boundary: overCap is true exactly at the cap in micros', () => {
    const cost = new CostTracker(0.3);
    for (let i = 0; i < 3; i++) cost.addRaw('a', toMicros(0.1));
    expect(cost.totalMicros()).toBe(300000);
    expect(cost.overCap()).toBe(true);
  });

  test('no float drift across ten small phases', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      runPhases(cost, dir, tenant, Array.from({ length: 10 }, () => ({ agent: 'qa-ai', usd: 0.1 })), 1.5);
      expect(cost.report().total_micros).toBe(1000000);
      expect(debitsOf(dir, tenant).reduce((a, r) => a + r.marked_up_price_micros, 0)).toBe(1500000);
    });
  });
});
