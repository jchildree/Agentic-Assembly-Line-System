'use strict';

const { toMicros, mulMicros } = require('../orchestrator/money-math');

// Rates are integer micro-USD per million tokens (1 USD/MTok = 1_000_000).
// Verified list prices; see RATE_SOURCE. Unknown models fall back to the provider
// _default row, which is the highest current list rate, so cost is over-estimated
// rather than silently under-billed.
const RATE_SOURCE = {
  claude: 'https://platform.claude.com/docs/en/about-claude/pricing',
  gemini: 'https://aistudio.google.com/docs/pricing',
  openai: 'https://developers.openai.com/api/docs/pricing',
  verifiedOn: '2026-12-17',
};

const RATES = {
  claude: {
    'claude-haiku-4-5-20251001': { in: 1_000_000, out: 5_000_000,  cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    'claude-sonnet-4-6':         { in: 3_000_000, out: 15_000_000, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    'claude-opus-4-8':           { in: 5_000_000, out: 25_000_000, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    _default:                    { in: 5_000_000, out: 25_000_000, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
  },
  gemini: {
    // Verified 2026-12-17 at https://aistudio.google.com/docs/pricing (standard, paid, text, <=200k).
    'gemini-3.1-flash-lite': { in: 250_000,   out: 1_500_000 },
    // 2026 rate is 0.75/3.75; the page lists 1.50/7.50 from 2027-01-01, used here.
    'gemini-3.8-flash':      { in: 1_500_000, out: 7_500_000 },
    // Deprecated ids still billed until routing ends 2026-12-31; they route to the models above.
    'gemini-2.5-flash':      { in: 300_000,   out: 2_500_000 }, // routes to gemini-3.5-flash-lite, verified 2026-12-19
    'gemini-2.5-pro':        { in: 1_500_000, out: 7_500_000 }, // routes to gemini-3.8-flash
    _default:                { in: 4_000_000, out: 20_000_000 }, // gemini-4-carbon, highest listed
  },
  openai: {
    'gpt-6-luna':  { in: 100_000,   out: 500_000 },   // verified 2026-12-19; replaces gpt-4o-mini
    'gpt-6.1-terra': { in: 1_000_000, out: 5_000_000 }, // verified 2026-12-19; replaces gpt-4o
    // gpt-4o rows stay for historical ledger rows; both models shut down 2027-01-14
    'gpt-4o-mini': { in: 150_000,   out: 600_000 },
    'gpt-4o':      { in: 2_500_000, out: 10_000_000 },
    'gpt-5.6-sol': { in: 5_000_000, out: 30_000_000 }, // verified 2026-12-19, short context (over 272K input: 10/45)
    _default:      { in: 5_000_000, out: 30_000_000 },
  },
  stub:  { _default: { in: 10_000_000, out: 0 } },
  local: { _default: { in: 0, out: 0 } },
};

// Per-image micro-USD for OpenAI image generation, keyed by model then size.
// ESTIMATE 2026-12-19: OpenAI publishes no per-image price for gpt-image-2.5-sunburst, only $30/MTok image output.
// Priced at high quality using the legacy output token counts (4160 square, 6240 portrait, 6208 landscape), so it over-estimates.
const IMAGE_RATES_MICROS = {
  'gpt-image-2.5-sunburst': {
    '1024x1024': 124_800,
    '1024x1536': 187_200,
    '1536x1024': 186_240,
    _default:    187_200,
  },
  _default: { _default: 187_200 },
};

function rateFor(provider, model) {
  const table = RATES[provider];
  if (!table) throw new Error(`Unknown provider for pricing: ${provider}`);
  return (model && table[model]) || table._default;
}

function pricingFor(provider, model) {
  const r = rateFor(provider, model);
  return {
    perMIn: r.in / 1_000_000,
    perMOut: r.out / 1_000_000,
    cacheWriteMultiplier: r.cacheWriteMultiplier ?? 1,
    cacheReadMultiplier: r.cacheReadMultiplier ?? 1,
  };
}

function termMicros(tokens, ratePerMTok) {
  return Math.round((tokens || 0) * ratePerMTok / 1_000_000);
}

function costMicros(provider, usage = {}) {
  const { model, tokens_in = 0, tokens_out = 0, tokens_cache_write = 0, tokens_cache_read = 0, image_usd = 0 } = usage;
  const r = rateFor(provider, model);
  const cacheWriteRate = mulMicros(r.in, r.cacheWriteMultiplier ?? 1);
  const cacheReadRate = mulMicros(r.in, r.cacheReadMultiplier ?? 1);
  return termMicros(tokens_in, r.in)
    + termMicros(tokens_out, r.out)
    + termMicros(tokens_cache_write, cacheWriteRate)
    + termMicros(tokens_cache_read, cacheReadRate)
    + toMicros(image_usd || 0);
}

function costUsd(provider, usage) {
  return costMicros(provider, usage) / 1_000_000;
}

function imageCostMicros(model, size, n = 1) {
  const modelRates = IMAGE_RATES_MICROS[model] || IMAGE_RATES_MICROS._default;
  const perImage = (size && modelRates[size] != null) ? modelRates[size] : modelRates._default;
  return perImage * (n || 0);
}

function imageCostUsd(model, size, n = 1) {
  return imageCostMicros(model, size, n) / 1_000_000;
}

module.exports = {
  RATE_SOURCE,
  RATES,
  rateFor,
  pricingFor,
  costMicros,
  costUsd,
  imageCostMicros,
  imageCostUsd,
};
