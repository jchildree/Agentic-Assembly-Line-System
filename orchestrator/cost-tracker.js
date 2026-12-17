'use strict';

const { costMicros, pricingFor } = require('../config/pricing');
const { MICROS_PER_USD, toMicros, isMicros } = require('./money-math');

const usdView = micros => micros / MICROS_PER_USD;

class CostTracker {
  constructor(capUsd) {
    this._capMicros = (capUsd != null && Number.isFinite(capUsd)) ? toMicros(capUsd) : Infinity;
    this._totalMicros = 0;
    this._lanes = {};
    this._cacheSavingsMicros = 0;
  }

  add(agentId, estimate) {
    const { provider, model, tokens_in = 0, tokens_out = 0, tokens_cache_write = 0, tokens_cache_read = 0, image_usd = 0 } = estimate || {};
    const micros = (provider && (tokens_in || tokens_out || tokens_cache_write || tokens_cache_read || image_usd))
      ? costMicros(provider, estimate)
      : 0;
    this._totalMicros += micros;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + micros;

    if (provider && tokens_cache_read) {
      const { perMIn, cacheReadMultiplier = 1 } = pricingFor(provider, model);
      const fullPriceUsd = (tokens_cache_read / 1_000_000) * perMIn;
      const actualUsd = fullPriceUsd * cacheReadMultiplier;
      this._cacheSavingsMicros += toMicros(fullPriceUsd) - toMicros(actualUsd);
    }

    return micros;
  }

  addRaw(agentId, micros) {
    const amount = micros || 0;
    if (!isMicros(amount) || amount < 0) {
      throw new Error('addRaw amount must be a non-negative safe integer (micros)');
    }
    this._totalMicros += amount;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + amount;
  }

  totalMicros() { return this._totalMicros; }

  overCap() { return this._totalMicros >= this._capMicros; }

  report() {
    const lanes = {};
    for (const k of Object.keys(this._lanes)) lanes[k] = usdView(this._lanes[k]);
    return {
      total_micros: this._totalMicros,
      cap_micros: this._capMicros,
      lanes_micros: { ...this._lanes },
      cacheSavingsMicros: this._cacheSavingsMicros,
      total_usd: usdView(this._totalMicros),
      cap_usd: Number.isFinite(this._capMicros) ? usdView(this._capMicros) : Infinity,
      lanes,
      cacheSavingsUsd: usdView(this._cacheSavingsMicros),
    };
  }
}

module.exports = { CostTracker };
