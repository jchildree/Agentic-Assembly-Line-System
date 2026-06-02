class CostTracker {
  constructor(capUsd) {
    this._cap = (capUsd != null) ? capUsd : Infinity;
    this._total = 0;
    this._lanes = {};
  }

  add(agentId, costEstimate) {
    const usd = (costEstimate && typeof costEstimate.usd === 'number') ? costEstimate.usd : 0;
    this._total += usd;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + usd;
  }

  overCap() { return this._total >= this._cap; }

  report() {
    return { total_usd: this._total, cap_usd: this._cap, lanes: { ...this._lanes } };
  }
}

module.exports = { CostTracker };
