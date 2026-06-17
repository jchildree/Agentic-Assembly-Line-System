const RATES = {
  claude:  { perMIn: 0.003,  perMOut: 0.015, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
  gemini:  { perMIn: 0.075,  perMOut: 0.30  },
  openai:  { perMIn: 0.005,  perMOut: 0.015 },
  stub:    { perMIn: 10,     perMOut: 0     },
  local:   { perMIn: 0,      perMOut: 0     }
};

function pricingFor(provider) {
  const r = RATES[provider];
  if (!r) throw new Error(`Unknown provider for pricing: ${provider}`);
  return r;
}

function costUsd(provider, { tokens_in, tokens_out, tokens_cache_write = 0, tokens_cache_read = 0 }) {
  const { perMIn, perMOut, cacheWriteMultiplier = 1, cacheReadMultiplier = 1 } = pricingFor(provider);
  return (tokens_in / 1_000_000) * perMIn
    + (tokens_out / 1_000_000) * perMOut
    + (tokens_cache_write / 1_000_000) * perMIn * cacheWriteMultiplier
    + (tokens_cache_read / 1_000_000) * perMIn * cacheReadMultiplier;
}

module.exports = { pricingFor, costUsd };
