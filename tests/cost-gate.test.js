'use strict';

const { CostGate } = require('../orchestrator/cost-gate');

describe('CostGate', () => {
  it('starts under cap', () => {
    const gate = new CostGate(5.00);
    expect(gate.overCap()).toBe(false);
  });

  it('is over cap after recording cost that exceeds the cap', () => {
    // gemini: 0.075/M in, 0.30/M out -- 1M/1M = $0.375 > $0.001
    const gate = new CostGate(0.001);
    gate.record('input-ai', { provider: 'gemini', tokens_in: 1_000_000, tokens_out: 1_000_000 });
    expect(gate.overCap()).toBe(true);
  });

  it('resumes with a pre-abort cost that approaches the cap', () => {
    // cap $0.05, resume $0.04, then claude 1M/1M = $0.018 -> total $0.058 > $0.05
    const gate = new CostGate(0.05, 0.04);
    gate.record('build-ai', { provider: 'claude', tokens_in: 1_000_000, tokens_out: 1_000_000 });
    expect(gate.overCap()).toBe(true);
  });

  it('report includes total_usd, cap_usd, and per-lane breakdown', () => {
    const gate = new CostGate(5.00);
    gate.record('input-ai', { provider: 'gemini', tokens_in: 0, tokens_out: 0 });
    const report = gate.report();
    expect(report).toHaveProperty('total_usd');
    expect(report).toHaveProperty('cap_usd', 5.00);
    expect(report.lanes).toHaveProperty('input-ai');
  });

  it('record returns the USD cost added for that agent', () => {
    const gate = new CostGate(5.00);
    // local provider: $0 per token
    const added = gate.record('build-ai', { provider: 'local', tokens_in: 999, tokens_out: 999 });
    expect(added).toBe(0);
  });
});
