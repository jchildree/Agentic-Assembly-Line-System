const { costUsd } = require('../config/pricing');

class CostTracker {
  constructor(capUsd) {
    this._cap = (capUsd != null) ? capUsd : Infinity;
    this._total = 0;
    this._lanes = {};
  }

  add(agentId, estimate) {
    const { provider, tokens_in = 0, tokens_out = 0 } = estimate || {};
    const usd = (provider && typeof tokens_in === 'number')
      ? costUsd(provider, { tokens_in, tokens_out })
      : 0;
    this._total += usd;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + usd;
    return usd;
  }

  addRaw(agentId, usd) {
    const amount = usd || 0;
    this._total += amount;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + amount;
  }

  overCap() { return this._total >= this._cap; }

  report() {
    return { total_usd: this._total, cap_usd: this._cap, lanes: { ...this._lanes } };
  }
}

module.exports = { CostTracker };
