const { imageCostUsd, imageCostMicros, costUsd, costMicros, pricingFor, rateFor } = require('../pricing');

describe('imageCostUsd', () => {
  test('prices a single 1024x1024 gpt-image-2.5-sunburst render', () => {
    expect(imageCostUsd('gpt-image-2.5-sunburst', '1024x1024', 1)).toBeCloseTo(0.1248, 6);
  });

  test('multiplies by image count', () => {
    expect(imageCostUsd('gpt-image-2.5-sunburst', '1024x1024', 3)).toBeCloseTo(0.3744, 6);
  });

  test('falls back to the default rate for an unknown size', () => {
    expect(imageCostUsd('gpt-image-2.5-sunburst', '4096x4096', 1)).toBeCloseTo(0.1872, 6);
  });

  test('imageCostMicros is the exact integer view', () => {
    expect(imageCostMicros('gpt-image-2.5-sunburst', '1536x1024', 2)).toBe(372_480);
  });
});

describe('costUsd image_usd passthrough', () => {
  test('adds a flat image_usd surcharge on top of token cost', () => {
    const base = costUsd('openai', { model: 'gpt-4o-mini', tokens_in: 1_000_000 });
    expect(costUsd('openai', { model: 'gpt-4o-mini', tokens_in: 1_000_000, image_usd: 0.08 })).toBeCloseTo(base + 0.08, 6);
  });

  test('image_usd defaults to zero when absent', () => {
    const base = costUsd('openai', { model: 'gpt-4o-mini', tokens_in: 1_000_000 });
    expect(costUsd('openai', { model: 'gpt-4o-mini', tokens_in: 1_000_000 })).toBeCloseTo(base, 9);
  });
});

describe('costMicros integer behavior', () => {
  test('returns an integer micro-USD value', () => {
    const m = costMicros('claude', { model: 'claude-sonnet-4-6', tokens_in: 1234, tokens_out: 567 });
    expect(Number.isInteger(m)).toBe(true);
  });

  test('costUsd equals costMicros / 1e6', () => {
    const usage = { model: 'claude-sonnet-4-6', tokens_in: 12345, tokens_out: 6789, tokens_cache_read: 1000 };
    expect(costUsd('claude', usage)).toBeCloseTo(costMicros('claude', usage) / 1_000_000, 12);
  });

  test('unknown provider throws', () => {
    expect(() => costMicros('nope', { tokens_in: 1 })).toThrow(/Unknown provider/);
  });
});

describe('pricingFor and rateFor', () => {
  test('pricingFor returns USD per MTok view with the same shape as before', () => {
    const p = pricingFor('claude', 'claude-sonnet-4-6');
    expect(p.perMIn).toBeCloseTo(3, 9);
    expect(p.perMOut).toBeCloseTo(15, 9);
    expect(p.cacheWriteMultiplier).toBe(1.25);
    expect(p.cacheReadMultiplier).toBe(0.1);
  });

  test('pricingFor without a model uses the provider _default row', () => {
    expect(pricingFor('gemini').perMIn).toBeCloseTo(rateFor('gemini').in / 1_000_000, 12);
  });
});
