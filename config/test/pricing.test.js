const { imageCostUsd, costUsd } = require('../pricing');

describe('imageCostUsd', () => {
  test('prices a single 1024x1024 gpt-image-1 render', () => {
    expect(imageCostUsd('gpt-image-1', '1024x1024', 1)).toBeCloseTo(0.04, 5);
  });

  test('multiplies by image count', () => {
    expect(imageCostUsd('gpt-image-1', '1024x1024', 3)).toBeCloseTo(0.12, 5);
  });

  test('falls back to the default rate for an unknown size', () => {
    expect(imageCostUsd('gpt-image-1', '4096x4096', 1)).toBeCloseTo(0.04, 5);
  });
});

describe('costUsd image_usd passthrough', () => {
  test('adds a flat image_usd surcharge on top of token cost', () => {
    const usd = costUsd('openai', { tokens_in: 1_000_000, tokens_out: 0, image_usd: 0.08 });
    expect(usd).toBeCloseTo(0.085, 5);
  });

  test('image_usd defaults to zero when absent', () => {
    const usd = costUsd('openai', { tokens_in: 1_000_000, tokens_out: 0 });
    expect(usd).toBeCloseTo(0.005, 5);
  });
});
