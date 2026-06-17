const RATES = {
  claude:  { perMIn: 0.003,  perMOut: 0.015, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
  gemini:  { perMIn: 0.075,  perMOut: 0.30  },
  openai:  { perMIn: 0.005,  perMOut: 0.015 },
  stub:    { perMIn: 10,     perMOut: 0     },
  local:   { perMIn: 0,      perMOut: 0     }
};

// Per-image USD for OpenAI image generation, keyed by model then size.
// Standard-quality gpt-image-1 list pricing as of 2026-06; update if rates change.
const IMAGE_RATES = {
  'gpt-image-1': {
    '1024x1024': 0.04,
    '1024x1536': 0.06,
    '1536x1024': 0.06,
    _default:    0.04
  },
  _default: { _default: 0.04 }
};

function pricingFor(provider) {
  const r = RATES[provider];
  if (!r) throw new Error(`Unknown provider for pricing: ${provider}`);
  return r;
}

function imageCostUsd(model, size, n = 1) {
  const modelRates = IMAGE_RATES[model] || IMAGE_RATES._default;
  const perImage = (size && modelRates[size] != null) ? modelRates[size] : modelRates._default;
  return perImage * (n || 0);
}

function costUsd(provider, { tokens_in, tokens_out, tokens_cache_write = 0, tokens_cache_read = 0, image_usd = 0 }) {
  const { perMIn, perMOut, cacheWriteMultiplier = 1, cacheReadMultiplier = 1 } = pricingFor(provider);
  return (tokens_in / 1_000_000) * perMIn
    + (tokens_out / 1_000_000) * perMOut
    + (tokens_cache_write / 1_000_000) * perMIn * cacheWriteMultiplier
    + (tokens_cache_read / 1_000_000) * perMIn * cacheReadMultiplier
    + (image_usd || 0);
}

module.exports = { pricingFor, costUsd, imageCostUsd };
