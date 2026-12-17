# Pricing Truth Audit and Micro-Dollar Pricing Module Implementation Plan

> SEAM OVERRIDE (stitch, wave 0 -> 1): M1 shipped `orchestrator/money-math.js`, NOT `config/money.js`.
> Exports: `toMicros(usd)`, `fromMicros(micros)` (returns a decimal STRING like "12.500000"), `mulMicros(micros, factor)`, `applyMargin(micros, marginRatio)` (marginRatio in [0,1): micros/(1-ratio); this is NOT a 1.5x multiplier), `round2`, `isFiniteNumber`.
> Wherever this plan says `config/money.js` or `require('./money')`, use `require('../orchestrator/money-math')` from `config/pricing.js`. The precondition check at the seam must test `orchestrator/money-math.js`. Do not create `config/money.js`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Plan path:** `docs/superpowers/plans/ras-launch/s3-neon-data-billing/money-pricing-audit/money-micros-and-pricing/pricing-truth-audit.md`
**ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (owner decisions: hosted service plus signed Electron app on greensidegaming.org; Postgres on Neon is the ledger; orchestrator/server.js is canonical).
**Depth:** 5 (leaf). Recursive-synthesis parent: `money-micros-and-pricing`, grandparent `money-pricing-audit`.

---

## Goal

Replace the understated, provider-only, USD-float price table in `config/pricing.js` with a per-model table of verified Anthropic, Gemini, and OpenAI list prices stored as integer micro-USD per million tokens. Keep the USD-number return signatures of `costUsd`, `imageCostUsd`, and `pricingFor` so the roughly 145 call sites (about 38 files) do not change shape. Add integer micro-USD variants (`costMicros`, `imageCostMicros`) for the Neon ledger. Pin the verified list prices in a dated regression test. Correct the CLAUDE.md pricing table.

## Architecture

- Prices are integer **micro-USD per million tokens** (`1 USD/MTok = 1_000_000 micro-USD/MTok`). Example: Sonnet 4.6 input is `3_000_000`.
- Token cost in micro-USD: `Math.round(tokens * rateMicrosPerMTok / 1_000_000)`, computed per term so no float accumulates in the ledger path.
- `costUsd(provider, usage)` = `costMicros(provider, usage) / 1_000_000`. The USD number is a view; the integer is the source of truth.
- Rates are keyed by `provider` then `model`. An unknown model falls back to the provider `_default` row, which is set to the highest current list rate for that provider so an unknown model over-estimates cost (safe for the cost cap) instead of silently under-billing. This is the fix for the ~1000x understatement.
- Stub and local rows keep their current test-fixture semantics.

## Seam Contracts

**Inputs this plan needs (from micro-dollar-helpers leaf, must exist before Task 4):**
- `config/money.js` exports `toMicros(usd: number) -> integer` (`Math.round(usd * 1e6)`) and `mulMicros(micros: integer, factor: number) -> integer` (`Math.round(micros * factor)`).
- If `config/money.js` is missing or lacks these exports, STOP. Do not inline a copy of the helpers. Report the blocker.

**Outputs this plan provides (consumed by the ledger / Neon plans):**
- `config/pricing.js` exports:
  - `costMicros(provider, usage) -> integer micro-USD` where `usage = { model, tokens_in, tokens_out, tokens_cache_write, tokens_cache_read, image_usd }` (all optional except provider; `image_usd` is USD and is converted with `toMicros`).
  - `imageCostMicros(model, size, n) -> integer micro-USD`.
  - `costUsd(provider, usage) -> number` (unchanged signature; now `costMicros / 1e6`).
  - `imageCostUsd(model, size, n) -> number` (unchanged signature).
  - `pricingFor(provider, model) -> { perMIn, perMOut, cacheWriteMultiplier, cacheReadMultiplier }` in USD (unchanged shape, extra optional `model` arg).
  - `rateFor(provider, model) -> { in, out, cacheWriteMultiplier, cacheReadMultiplier }` in integer micro-USD per MTok.
  - `RATE_SOURCE` object: `{ claude, gemini, openai, verifiedOn }`.
- The ledger plan uses `costMicros` only. No float money is written to Postgres.

## Files Touched (exact)

| Path | Action |
|------|--------|
| `config/pricing.js` | Rewrite |
| `config/test/pricing.test.js` | Rewrite (reconcile) |
| `orchestrator/test/pricing-regression.test.js` | Create |
| `CLAUDE.md` | Edit "Cost Tracking" section only |
| `adapters/claude-code.js` | Pass `model` into cost usage (only if cost is computed there; check in Task 7) |
| `adapters/gemini.js` | Same as above (Task 7) |
| `adapters/qa-ai.js` | Same as above (Task 7) |
| `orchestrator/build-ai-loop.js` | Add `model` to `totalUsage` passed to `costUsd` (Task 7) |
| `orchestrator/input-ai-loop.js` | Same (Task 7) |
| `orchestrator/qa-ai-loop.js` | Same (Task 7) |
| `orchestrator/qa-media-loop.js` | Same (Task 7) |
| `orchestrator/test/*.test.js` | Only numeric expectations that pinned the old stored rates (Task 6) |

No other source file changes. No file in `config/cloudflare/` is touched.

## Conventions for This Plan

- ASCII only in every file written. No em-dashes, no smart quotes. Use `--` only where shown, and `-` in prose.
- Shell is PowerShell 7 on Windows 11, but all commands below use `npx jest` and `node` which work in PowerShell and Git Bash. Run from `E:\repos\AALS`.
- Do not commit on `main`. Work on the current branch `feat/ouroboros-console` or a child branch `feat/pricing-micros`.
- Commit messages end with `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

---

### Task 0: Preconditions

**Files:** none modified.

- [ ] **Step 1: Confirm branch is not main**

Run:
```powershell
git -C E:\repos\AALS rev-parse --abbrev-ref HEAD
```
Expected: a branch name other than `main`. If the output is `main`, run `git -C E:\repos\AALS switch -c feat/pricing-micros` before continuing.

- [ ] **Step 2: Confirm the micro-dollar helpers exist**

Run:
```powershell
node -e "const m=require('E:/repos/AALS/config/money.js'); console.log(typeof m.toMicros, typeof m.mulMicros, m.toMicros(0.04), m.mulMicros(3000000, 1.25))"
```
Expected output exactly:
```
function function 40000 3750000
```
If the module is missing or prints anything else, STOP and report that micro-dollar-helpers has not landed.

- [ ] **Step 3: Record the baseline test state**

Run:
```powershell
npx jest 2>&1 | Select-Object -Last 8
```
Expected: a summary line of the form `Tests:       N passed, N total` with zero failures. Record the count N. If there are pre-existing failures, record their file names in the checkpoint; do not fix unrelated tests in this plan.

---

### Task 1: Verify list prices against primary sources

**Files:** none modified. Output is a worksheet kept in the scratchpad: `E:\claude-tmp\claude\s\927604448525\scratchpad\pricing-verification.md`.

The prices below are the ONLY values this plan is allowed to write. They were fetched from the Anthropic pricing page during the audit that produced this plan. Anything not confirmed here must be confirmed in this task before Task 4.

- [ ] **Step 1: Anthropic (Claude) list prices**

Use ToolSearch to load `mcp__plugin_claude-platform_docs__search_docs` and `mcp__plugin_claude-platform_docs__get_doc`, then query "pricing" and fetch the pricing doc. Record for each model in this list the input and output price per million tokens, the 5-minute cache write price, and the cache hit price:

Models in use (grep of `adapters/claude-code.js` lines 34-37):
- `claude-haiku-4-5-20251001`
- `claude-sonnet-4-6`
- `claude-opus-4-8`

Already confirmed by the audit fetch (re-confirm, do not change without evidence):
- `claude-sonnet-4-6`: input $3 per MTok, output $15 per MTok.
- Cache write 5-minute: 1.25x base input. Cache write 1-hour: 2x base input (not used by adapters; confirm with `grep -rn "ttl" adapters` returning nothing).
- Cache hit: 0.1x base input for this model.
- Batch API: 50 percent off. Not applied by this module (adapters do not use Batch). Record as a known non-applied discount.
- `inference_geo` US multiplier 1.1x: not applied (adapters do not set it). Record as a known non-applied multiplier.

If the fetch does not return a price for `claude-haiku-4-5-20251001` or `claude-opus-4-8`, record `UNVERIFIED` for that model and use the provider `_default` row (the highest current Claude list rate on the page) in Task 4. Do not guess a number.

- [ ] **Step 2: Gemini list prices**

Use WebFetch on `https://ai.google.dev/gemini-api/docs/pricing` and record the standard (paid tier, text/image/video, not Batch, not context-cache storage) input and output prices per million tokens for:
- `gemini-2.5-flash`
- `gemini-2.5-pro` (use the lower tier of the two prompt-length bands and note the band boundary)
- `gemini-2.0-flash`

If any model is not on the page, record `UNVERIFIED`.

- [ ] **Step 3: OpenAI list prices**

Determine the default chat model: `grep -n "OPENAI_EFFORT_MODELS" E:\repos\AALS\adapters\qa-ai.js` and read the map values (the default fallback is `gpt-4o-mini` per `adapters/qa-ai.js` line 120). Use WebFetch on `https://openai.com/api/pricing/` and record standard input and output prices per million tokens for every model value in that map plus `gpt-4o-mini`. Also record the `gpt-image-1` standard image prices by size (1024x1024, 1024x1536, 1536x1024) from `https://platform.openai.com/docs/pricing` and confirm the current `IMAGE_RATES` values (0.04 and 0.06 USD).

- [ ] **Step 4: Write the worksheet**

Write `pricing-verification.md` in the scratchpad with one table row per model: provider, model id, input USD/MTok, output USD/MTok, cache write multiplier, cache read multiplier, source URL, fetch date (ISO, today), status (`VERIFIED` or `UNVERIFIED`).

Expected: every model row has a source URL and a date. Any `UNVERIFIED` row must be listed in the final report to the owner.

- [ ] **Step 5: Gate**

If the Anthropic Sonnet 4.6 row does not read $3 / $15, STOP. The audit premise is wrong; report the discrepancy and do not continue.

---

### Task 2: Write the failing regression test

**Files:**
- Create: `E:\repos\AALS\orchestrator\test\pricing-regression.test.js`

- [ ] **Step 1: Create the test file**

Write this exact content (replace the two `<<VERIFIED: ...>>` markers in the header comment with the dates and URLs from the worksheet; replace the `HAIKU_IN`, `HAIKU_OUT`, `OPUS_IN`, `OPUS_OUT` constants with the verified micro-USD values, which are the USD per MTok value times 1_000_000; if a model is `UNVERIFIED`, omit its describe block instead of guessing):

```javascript
'use strict';

// Pinned list prices. Source of truth for the values is config/pricing.js.
// Verified against the Anthropic pricing page (https://docs.anthropic.com/en/docs/about-claude/pricing),
// Gemini API pricing (https://ai.google.dev/gemini-api/docs/pricing) and
// OpenAI API pricing (https://openai.com/api/pricing/) on <<VERIFIED: ISO date from worksheet>>.
// If a provider changes its list price, update this file in the same commit as config/pricing.js
// and bump the verifiedOn date. A failing test here is a pricing change, not a flaky test.

const { costMicros, costUsd, imageCostMicros, rateFor } = require('../../config/pricing');

describe('Claude list prices (USD per MTok, verified)', () => {
  test('claude-sonnet-4-6 input is $3 per MTok', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_in: 1_000_000 })).toBe(3_000_000);
  });

  test('claude-sonnet-4-6 output is $15 per MTok', () => {
    expect(costMicros('claude', { model: 'claude-sonnet-4-6', tokens_out: 1_000_000 })).toBe(15_000_000);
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
  test('gemini-2.5-flash input and output match the verified page', () => {
    // Replace IN / OUT with verified micro-USD per MTok values (USD x 1_000_000).
    expect(rateFor('gemini', 'gemini-2.5-flash').in).toBe(/* IN */ 0);
    expect(rateFor('gemini', 'gemini-2.5-flash').out).toBe(/* OUT */ 0);
  });
});

describe('OpenAI list prices (USD per MTok, verified)', () => {
  test('default chat model input and output match the verified page', () => {
    // Replace with the verified values for gpt-4o-mini (or the model in OPENAI_EFFORT_MODELS).
    expect(rateFor('openai', 'gpt-4o-mini').in).toBe(/* IN */ 0);
    expect(rateFor('openai', 'gpt-4o-mini').out).toBe(/* OUT */ 0);
  });

  test('gpt-image-1 1024x1024 is $0.04 per image', () => {
    expect(imageCostMicros('gpt-image-1', '1024x1024', 1)).toBe(40_000);
  });
});

describe('unknown model fallback is conservative', () => {
  test('unknown Claude model uses the provider _default (never zero)', () => {
    expect(costMicros('claude', { model: 'claude-unknown-9', tokens_in: 1_000_000 })).toBeGreaterThan(0);
  });
});
```

Note on the Gemini and OpenAI blocks: the `/* IN */ 0` placeholders are a deliberate gate. Before running the test in Step 2, replace every `/* ... */ 0` with the verified integer from the worksheet. If the worksheet marks a model `UNVERIFIED`, delete that `test` block. Do not leave any `0` in the file.

- [ ] **Step 2: Replace the placeholders**

Edit the file so that the Gemini `in`/`out` and OpenAI `in`/`out` values are the verified integers. Verify with:
```powershell
Select-String -Path E:\repos\AALS\orchestrator\test\pricing-regression.test.js -Pattern "/\* (IN|OUT) \*/ 0"
```
Expected: no output (exit code 1 is acceptable here because no match means success).

- [ ] **Step 3: Run it and confirm it fails for the right reason**

Run:
```powershell
npx jest orchestrator/test/pricing-regression.test.js 2>&1 | Select-Object -First 40
```
Expected: FAIL. Failures are `costMicros is not a function` or `rateFor is not a function` (the module is still the old one). A failure caused by a wrong expected value is a bug in the test, fix before continuing.

---

### Task 3: Confirm the old pricing module's behavior (characterization)

**Files:** none modified.

- [ ] **Step 1: Capture today's numbers**

Run:
```powershell
node -e "const p=require('E:/repos/AALS/config/pricing.js'); console.log(p.costUsd('claude',{tokens_in:1e6,tokens_out:1e6}), p.costUsd('openai',{tokens_in:1e6}), p.imageCostUsd('gpt-image-1','1024x1536',2))"
```
Expected output exactly: `0.018 0.005 0.12`. This proves the old Claude figure is 1000x low: Sonnet 4.6 at 1M in + 1M out is $18.00.

---

### Task 4: Rewrite config/pricing.js

**Files:**
- Modify (full rewrite): `E:\repos\AALS\config\pricing.js`

- [ ] **Step 1: Write the new module**

Write this content. Replace each `<<RATE>>` with the verified integer from the worksheet (USD per MTok times 1_000_000, written as an integer with underscores). For a model marked `UNVERIFIED`, use the provider `_default` row value and add a `// UNVERIFIED at <date>` trailing comment on that line. ASCII only.

```javascript
'use strict';

const { toMicros, mulMicros } = require('./money');

// Rates are integer micro-USD per million tokens (1 USD/MTok = 1_000_000).
// Verified list prices; see RATE_SOURCE. Unknown models fall back to the provider
// _default row, which is the highest current list rate, so cost is over-estimated
// rather than silently under-billed.
const RATE_SOURCE = {
  claude: 'https://docs.anthropic.com/en/docs/about-claude/pricing',
  gemini: 'https://ai.google.dev/gemini-api/docs/pricing',
  openai: 'https://openai.com/api/pricing/',
  verifiedOn: '<<VERIFIED_ISO_DATE>>',
};

const RATES = {
  claude: {
    'claude-haiku-4-5-20251001': { in: <<HAIKU_IN>>, out: <<HAIKU_OUT>>, cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    'claude-sonnet-4-6':         { in: 3_000_000,    out: 15_000_000,     cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    'claude-opus-4-8':           { in: <<OPUS_IN>>,   out: <<OPUS_OUT>>,   cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
    _default:                    { in: <<OPUS_IN>>,   out: <<OPUS_OUT>>,   cacheWriteMultiplier: 1.25, cacheReadMultiplier: 0.1 },
  },
  gemini: {
    'gemini-2.5-flash': { in: <<GF25_IN>>, out: <<GF25_OUT>> },
    'gemini-2.5-pro':   { in: <<GP25_IN>>, out: <<GP25_OUT>> },
    'gemini-2.0-flash': { in: <<GF20_IN>>, out: <<GF20_OUT>> },
    _default:           { in: <<GP25_IN>>, out: <<GP25_OUT>> },
  },
  openai: {
    'gpt-4o-mini': { in: <<OAI_MINI_IN>>, out: <<OAI_MINI_OUT>> },
    _default:      { in: <<OAI_MAX_IN>>,  out: <<OAI_MAX_OUT>>  },
  },
  stub:  { _default: { in: 10_000_000, out: 0 } },
  local: { _default: { in: 0, out: 0 } },
};

// Per-image micro-USD for OpenAI image generation, keyed by model then size.
const IMAGE_RATES_MICROS = {
  'gpt-image-1': {
    '1024x1024': 40_000,
    '1024x1536': 60_000,
    '1536x1024': 60_000,
    _default:    40_000,
  },
  _default: { _default: 40_000 },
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
```

Notes for the implementer:
- `termMicros` multiplies before dividing, so a `tokens * rate` product stays well below `Number.MAX_SAFE_INTEGER` (1e13 << 9e15).
- `mulMicros` is used only for the cache rates; `toMicros` only for the `image_usd` USD surcharge.
- The `<<...>>` markers MUST all be replaced. Verify with:
```powershell
Select-String -Path E:\repos\AALS\config\pricing.js -Pattern "<<"
```
Expected: no output.

- [ ] **Step 2: Check the file is ASCII**

Run:
```powershell
node -e "const s=require('fs').readFileSync('E:/repos/AALS/config/pricing.js','utf8'); console.log(/[^\x00-\x7F]/.test(s) ? 'NON-ASCII' : 'ASCII OK')"
```
Expected: `ASCII OK`.

- [ ] **Step 3: Run the regression test**

Run:
```powershell
npx jest orchestrator/test/pricing-regression.test.js 2>&1 | Select-Object -Last 15
```
Expected: `Tests: 0 failed` with all tests in the file passing. If an UNVERIFIED model's block is still present, that test fails; delete the block (the worksheet gate says so).

---

### Task 5: Reconcile config/test/pricing.test.js

**Files:**
- Modify (full rewrite): `E:\repos\AALS\config\test\pricing.test.js`

The old `costUsd('openai', ...)` assertions pinned the old stored value (0.005 per 1M), which is no longer the verified rate. Replace them so the expected value is derived from the exported table rather than a magic number, and keep the behavioral assertions.

- [ ] **Step 1: Write the file**

```javascript
const { imageCostUsd, imageCostMicros, costUsd, costMicros, pricingFor, rateFor } = require('../pricing');

describe('imageCostUsd', () => {
  test('prices a single 1024x1024 gpt-image-1 render', () => {
    expect(imageCostUsd('gpt-image-1', '1024x1024', 1)).toBeCloseTo(0.04, 6);
  });

  test('multiplies by image count', () => {
    expect(imageCostUsd('gpt-image-1', '1024x1024', 3)).toBeCloseTo(0.12, 6);
  });

  test('falls back to the default rate for an unknown size', () => {
    expect(imageCostUsd('gpt-image-1', '4096x4096', 1)).toBeCloseTo(0.04, 6);
  });

  test('imageCostMicros is the exact integer view', () => {
    expect(imageCostMicros('gpt-image-1', '1536x1024', 2)).toBe(120_000);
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
```

- [ ] **Step 2: Run**

Run:
```powershell
npx jest config/test/pricing.test.js 2>&1 | Select-Object -Last 12
```
Expected: `Tests: 0 failed`.

---

### Task 6: Full suite and pinned-expectation sweep

**Files:** only test files that pin old stored rates.

- [ ] **Step 1: Run everything**

Run:
```powershell
npm test 2>&1 | Select-Object -Last 60
```
Expected: compare against the baseline count from Task 0 Step 3. Any new failure must be one of:
- a test asserting an exact dollar value computed from the old per-provider rates (for example `0.018`, `0.005`, `0.075`, `0.003`), or
- a test expecting `costUsd` with no `model` to equal the old provider value.

Fix only those numeric expectations, replacing the magic number with `costUsd(provider, { model, ... })` or the verified integer. Do not weaken assertions to `toBeGreaterThan(0)`.

- [ ] **Step 2: Grep for stale constants**

Run:
```powershell
Select-String -Path E:\repos\AALS\orchestrator\test\*.js,E:\repos\AALS\config\test\*.js -Pattern "0\.003|0\.015|0\.075|0\.30\b"
```
Expected: no matches that assert on cost, or each match has been reviewed and is an unrelated fixture. Record any reviewed matches in the commit message body.

- [ ] **Step 3: Confirm the suite count is unchanged or grew by the new tests**

Expected: `Tests:` count = baseline + the tests added in Tasks 2 and 5 (minus any deleted UNVERIFIED blocks), with zero failures.

---

### Task 7: Pass the model into every cost call site

**Files:** the adapter and loop files listed in "Files Touched". Without this, every call falls through to `_default` (the highest rate), which over-estimates cost.

- [ ] **Step 1: Locate the usage objects**

Run:
```powershell
Select-String -Path E:\repos\AALS\orchestrator\*.js,E:\repos\AALS\adapters\*.js -Pattern "costUsd\(|totalUsage|costEst|costEstimate\s*=" | Select-Object -First 60
```
Expected: the call sites in `build-ai-loop.js` (lines near 79 and 136), `input-ai-loop.js` (near 99), `qa-ai-loop.js` (near 132, 189, 215), `qa-media-loop.js` (near 126, 156), and `cost-tracker.js` line 14.

- [ ] **Step 2: Add `model` to each usage object**

For each `costUsd(provider, usage)` call, make sure `usage` carries the model string the adapter actually sent. Preferred approach: have the adapter return `model` on its usage object (the adapter already knows `modelName` or `CLAUDE_EFFORT_MODELS[effort]`). Edit `adapters/claude-code.js`, `adapters/gemini.js`, and `adapters/qa-ai.js` so the usage they emit includes `model: <modelName>`. Then make the loops pass that usage object through unchanged.

For `orchestrator/cost-tracker.js` line 14, forward `estimate.model` if present: change `costUsd(provider, estimate)` so it reads the model from the estimate; no signature change.

- [ ] **Step 3: Verify no call drops the model**

Run:
```powershell
npm test 2>&1 | Select-Object -Last 6
```
Expected: `Tests:` with zero failures. Then add one assertion to `orchestrator/test/cost-tracker.test.js` only if it does not already cover it: a usage with `model: 'claude-sonnet-4-6'` yields the Sonnet rate, not the `_default` rate. Run again and expect zero failures.

---

### Task 8: Correct the CLAUDE.md pricing table

**Files:**
- Modify: `E:\repos\AALS\CLAUDE.md` (section "### Cost Tracking" only)

- [ ] **Step 1: Replace the section**

Use Edit with `old_string` being the exact current block:

```
Per-provider rates (token per million):

| Provider | Input | Output |
|----------|-------|--------|
| Claude | $0.003 | $0.015 |
| Gemini | $0.075 | $0.30 |
| OpenAI | $0.005 | $0.015 |
| stub | $10 | $0 |
| local | $0 | $0 |

Cost cap enforcement in `orchestrator/cost-tracker.js`; breach advances state to ABORTED.
```

`new_string` (fill the `<<...>>` cells from the worksheet, in USD per million tokens, as plain numbers; no placeholders may remain):

```
List prices in USD per million tokens (source of truth: `config/pricing.js`, verified <<VERIFIED_ISO_DATE>>). Stored internally as integer micro-USD per MTok.

| Provider | Model | Input | Output |
|----------|-------|-------|--------|
| Claude | claude-haiku-4-5-20251001 | <<HAIKU_IN_USD>> | <<HAIKU_OUT_USD>> |
| Claude | claude-sonnet-4-6 | 3 | 15 |
| Claude | claude-opus-4-8 | <<OPUS_IN_USD>> | <<OPUS_OUT_USD>> |
| Gemini | gemini-2.5-flash | <<GF25_IN_USD>> | <<GF25_OUT_USD>> |
| Gemini | gemini-2.5-pro | <<GP25_IN_USD>> | <<GP25_OUT_USD>> |
| Gemini | gemini-2.0-flash | <<GF20_IN_USD>> | <<GF20_OUT_USD>> |
| OpenAI | gpt-4o-mini | <<OAI_MINI_IN_USD>> | <<OAI_MINI_OUT_USD>> |
| stub | (test fixture) | 10 | 0 |
| local | (no cost) | 0 | 0 |

Claude cache write: 1.25x input (5-minute TTL); cache hit: 0.1x input. Not applied: Batch 50% discount, `inference_geo` 1.1x. Unknown models fall back to the provider `_default` row (highest current rate), so cost is over-estimated, never zero.

Cost cap enforcement in `orchestrator/cost-tracker.js`; breach advances state to ABORTED.
```

- [ ] **Step 2: Check CLAUDE.md is ASCII and has no placeholders**

Run:
```powershell
Select-String -Path E:\repos\AALS\CLAUDE.md -Pattern "<<|[^\x00-\x7F]"
```
Expected: no output.

---

### Task 9: Final verification and commit

- [ ] **Step 1: Full verification**

Run:
```powershell
npm test 2>&1 | Select-Object -Last 6
node -e "const p=require('E:/repos/AALS/config/pricing.js'); console.log(p.costUsd('claude',{model:'claude-sonnet-4-6',tokens_in:1e6,tokens_out:1e6}), p.costMicros('claude',{model:'claude-sonnet-4-6',tokens_in:1e6,tokens_out:1e6}))"
```
Expected: the test summary shows zero failures. The node line prints exactly `18 18000000`. Anything else means the module is not wired correctly; do not commit.

- [ ] **Step 2: Scan changed files for non-ASCII**

Run:
```powershell
git -C E:\repos\AALS diff --name-only | ForEach-Object { Select-String -Path (Join-Path E:\repos\AALS $_) -Pattern "[^\x00-\x7F]" -ErrorAction SilentlyContinue }
```
Expected: no output.

- [ ] **Step 3: Commit**

Run:
```powershell
git -C E:\repos\AALS add config/pricing.js config/test/pricing.test.js orchestrator/test/pricing-regression.test.js CLAUDE.md adapters/claude-code.js adapters/gemini.js adapters/qa-ai.js orchestrator/build-ai-loop.js orchestrator/input-ai-loop.js orchestrator/qa-ai-loop.js orchestrator/qa-media-loop.js orchestrator/cost-tracker.js
git -C E:\repos\AALS commit -m @'
fix(pricing): per-model list prices in integer micro-USD

Stored Claude rates were per-1K values, understating Sonnet 4.6 by 1000x.
Rates are now keyed by provider and model, stored as integer micro-USD per
MTok, with costMicros for the ledger and USD-returning costUsd unchanged.
Regression test pins verified list prices.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```
Expected: a commit hash line. Do NOT push in this plan.

---

## Done Criteria

- `config/pricing.js` has no `<<` markers, is ASCII, and exports `costMicros`, `imageCostMicros`, `rateFor`, `RATE_SOURCE` plus the unchanged `costUsd`, `imageCostUsd`, `pricingFor`.
- `orchestrator/test/pricing-regression.test.js` passes and contains a dated source comment.
- `npm test` shows zero failures and a count at or above baseline.
- CLAUDE.md "Cost Tracking" table matches `config/pricing.js` values.
- Any `UNVERIFIED` model is listed in the final report to the owner, with its fallback value.

## Known Gaps Reported, Not Fixed Here

- Batch 50% discount and `inference_geo` 1.1x are not applied. A future plan can add them if the adapters start using Batch.
- 1-hour cache write (2x) is not modelled; adapters do not set a 1-hour TTL.
- Ledger persistence of `costMicros` belongs to the Neon ledger plan, not this one.
