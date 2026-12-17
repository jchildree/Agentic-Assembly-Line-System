const { costUsd, pricingFor } = require('../config/pricing');

class CostTracker {
  constructor(capUsd) {
    this._cap = (capUsd != null) ? capUsd : Infinity;
    this._total = 0;
    this._lanes = {};
    this._cacheSavingsUsd = 0;
  }

  add(agentId, estimate) {
    const { provider, model, tokens_in = 0, tokens_out = 0, tokens_cache_write = 0, tokens_cache_read = 0, image_usd = 0 } = estimate || {};
    const usd = (provider && (tokens_in || tokens_out || tokens_cache_write || tokens_cache_read || image_usd))
      ? costUsd(provider, estimate)
      : 0;
    this._total += usd;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + usd;

    if (provider && tokens_cache_read) {
      const { perMIn, cacheReadMultiplier = 1 } = pricingFor(provider, model);
      const fullPriceUsd = (tokens_cache_read / 1_000_000) * perMIn;
      const actualUsd = fullPriceUsd * cacheReadMultiplier;
      this._cacheSavingsUsd += (fullPriceUsd - actualUsd);
    }

    return usd;
  }

  addRaw(agentId, usd) {
    const amount = usd || 0;
    this._total += amount;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + amount;
  }

  overCap() { return this._total >= this._cap; }

  report() {
    return { total_usd: this._total, cap_usd: this._cap, lanes: { ...this._lanes }, cacheSavingsUsd: this._cacheSavingsUsd };
  }
}

module.exports = { CostTracker };
