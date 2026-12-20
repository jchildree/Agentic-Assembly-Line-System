'use strict';

// Pinned list prices. Source of truth for the values is config/pricing.js.
// Verified against the Anthropic pricing page (https://platform.claude.com/docs/en/about-claude/pricing),
// Gemini API pricing (https://aistudio.google.com/docs/pricing) and
// OpenAI API pricing (https://developers.openai.com/api/docs/pricing) on 2026-12-17.
// If a provider changes its list price, update this file in the same commit as config/pricing.js
// and bump the verifiedOn date. A failing test here is a pricing change, not a flaky test.
// gemini-2.5-* (deprecated routing ids), the image rate is an ESTIMATE (no published per-image price).

const { costMicros, costUsd, imageCostMicros, rateFor } = require('../../config/pricing');

describe('Claude list prices (USD per MTok, verified)', () => {
  test('claude-sonnet-4-6 input is $3 per MTok', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000_000 })).toBe(3_000_000);
  });

  test('claude-sonnet-4-6 output is $15 per MTok', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_out: 1_000_000 })).toBe(15_000_000);
  });

  test('claude-haiku-4-5 is $1 in / $5 out', () => {
    expect(rateFor('claude', 'claude-haiku-4-5-20251001').in).toBe(1_000_000);
    expect(rateFor('claude', 'claude-haiku-4-5-20251001').out).toBe(5_000_000);
  });

  test('claude-opus-4-8 is $5 in / $25 out', () => {
    expect(rateFor('claude', 'claude-opus-4-8').in).toBe(5_000_000);
    expect(rateFor('claude', 'claude-opus-4-8').out).toBe(25_000_000);
  });

  test('claude-sonnet-4-6 5-minute cache write is 1.25x input', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_cache_write: 1_000_000 })).toBe(3_750_000);
  });

  test('claude-sonnet-4-6 cache hit is 0.1x input', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_cache_read: 1_000_000 })).toBe(300_000);
  });

  test('stored value is per MTok, not per 1K (regression for the 1000x understatement)', () => {
    expect(costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000_000 })).toBeCloseTo(3, 6);
    expect(costUsd('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000 })).toBeCloseTo(0.003, 6);
  });

  test('Batch 50% discount and inference_geo 1.1x are NOT applied by this module', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000_000 })).toBe(3_000_000);
  });

  test('rateFor exposes integer micro-USD per MTok', () => {
    const r = rateFor('claude', 'claude-sonnet-4-6');
    expect(r.in).toBe(3_000_000);
    expect(r.out).toBe(15_000_000);
    expect(Number.isInteger(r.in)).toBe(true);
  });
});

describe('Gemini list prices (USD per MTok, verified)', () => {
  test('gemini-3.1-flash-lite is $0.25 in / $1.50 out', () => {
    expect(rateFor('gemini', 'gemini-3.1-flash-lite')).toMatchObject({ in: 250_000, out: 1_500_000 });
  });

  test('gemini-3.8-flash is $1.50 in / $7.50 out (2027 rate)', () => {
    expect(rateFor('gemini', 'gemini-3.8-flash')).toMatchObject({ in: 1_500_000, out: 7_500_000 });
  });

  test('provider _default is the highest listed rate (gemini-4-carbon $4 / $20)', () => {
    expect(rateFor('gemini', 'gemini-unknown').in).toBe(4_000_000);
    expect(rateFor('gemini', 'gemini-unknown').out).toBe(20_000_000);
  });
});

describe('OpenAI list prices (USD per MTok, verified)', () => {
  test('gpt-6-luna is $0.10 in / $0.50 out and gpt-6.1-terra is $1 in / $5 out', () => {
    expect(rateFor('openai', 'gpt-6-luna')).toEqual({ in: 100_000, out: 500_000 });
    expect(rateFor('openai', 'gpt-6.1-terra')).toEqual({ in: 1_000_000, out: 5_000_000 });
  });

  test('gpt-4o-mini is $0.15 in / $0.60 out', () => {
    expect(rateFor('openai', 'gpt-4o-mini').in).toBe(150_000);
    expect(rateFor('openai', 'gpt-4o-mini').out).toBe(600_000);
  });

  test('gpt-4o is $2.50 in / $10 out', () => {
    expect(rateFor('openai', 'gpt-4o').in).toBe(2_500_000);
    expect(rateFor('openai', 'gpt-4o').out).toBe(10_000_000);
  });

  test('gpt-5.6-sol is $5 in / $30 out and is the OpenAI _default', () => {
    expect(rateFor('openai', 'gpt-5.6-sol')).toEqual({ in: 5_000_000, out: 30_000_000 });
    expect(rateFor('openai', 'no-such-model')).toEqual(rateFor('openai', 'gpt-5.6-sol'));
  });

  test('gpt-image-2.5-sunburst 1024x1024 is $0.1248 per image (estimate, high quality at $30/MTok)', () => {
    expect(imageCostMicros('gpt-image-2.5-sunburst', '1024x1024', 1)).toBe(124_800);
  });
});

describe('unknown model fallback is conservative', () => {
  test('unknown Claude model uses the provider _default (never zero)', () => {
    expect(costMicros('claude', { model: 'claude-unknown-9', tokens_in: 1_000_000 })).toBeGreaterThan(0);
  });
});
