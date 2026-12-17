# Micro-dollar Integer Money Helpers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend `orchestrator/money-math.js` with integer-only micro-dollar helpers (`toMicros`, `fromMicros`, `mulMicros`, `applyMargin`) that round half-up with a documented sign rule and throw on non-finite, non-integer, or unsafe values, with full Jest coverage in a new test file. No callers change in this plan.

**Architecture:** Pure CommonJS module, no I/O, no dependencies. One micro-dollar = 1e-6 USD. Every money-bearing result is a safe integer count of micros. Floating-point noise from USD-to-micro scaling is removed by rounding the product to 15 significant digits before the integer rounding step. Rounding is half away from zero (so -1.5 becomes -2 and 1.5 becomes 2). `fromMicros` is the one exception to "integer results": it returns an exact decimal string for display and does not carry money arithmetic.

**Tech Stack:** Node.js (CommonJS, `'use strict'`), Jest 29.7.0 (`npm test` runs `orchestrator/test/*.test.js`).

---

## Seam contracts

**Inputs needed from other plans:** none. This plan depends on nothing and runs in wave 0, before the pricing audit child (`money-pricing-audit`).

**Outputs provided to downstream plans:**

| Export | Signature | Returns | Notes |
|---|---|---|---|
| `toMicros` | `toMicros(usd: number) -> integer` | safe integer micros | USD float to micros, half away from zero |
| `fromMicros` | `fromMicros(micros: integer) -> string` | decimal string with exactly 6 fractional digits, e.g. `"1.500000"`, `"-0.000001"` | exact, no float; display only |
| `mulMicros` | `mulMicros(micros: integer, factor: number) -> integer` | safe integer micros | `micros * factor`, half away from zero |
| `applyMargin` | `applyMargin(micros: integer, marginRatio: number) -> integer` | safe integer micros | price = cost / (1 - marginRatio); `0 <= marginRatio < 1`; `marginRatio` is the share of the final price that is margin |
| `round2` | unchanged | number | existing behaviour preserved |
| `isFiniteNumber` | unchanged | boolean | existing behaviour preserved |

Downstream pricing audit must import these names exactly. Any change to the `marginRatio` meaning (markup on cost instead of share of price) is a breaking change for that child and must be decided here, not there.

**Error contract (all four helpers):**
- Non-`number` argument: `TypeError`.
- `number` argument that is not finite, not a safe integer where an integer is required, or whose rounded result is outside the safe integer range: `RangeError`.
- `applyMargin` with `marginRatio < 0` or `marginRatio >= 1`: `RangeError`.

## Files touched

- Modify: `E:\repos\AALS\orchestrator\money-math.js`
- Create: `E:\repos\AALS\orchestrator\test\money-math.test.js`

No other file is read or written by this plan. No caller of `money-math.js` changes.

---

## Task 1: Write the failing test file (TDD red)

**Files:**
- Create: `E:\repos\AALS\orchestrator\test\money-math.test.js`

- [ ] **Step 1: Create the test file with the full test suite**

Write exactly this content to `E:\repos\AALS\orchestrator\test\money-math.test.js`:

```javascript
'use strict';

const m = require('../money-math');

describe('round2 and isFiniteNumber (unchanged behaviour)', () => {
  test('round2 keeps two-decimal behaviour', () => {
    expect(m.round2(1.005)).toBe(1.01);
    expect(m.round2(2.5)).toBe(2.5);
  });

  test('isFiniteNumber rejects NaN and strings, accepts finite numbers', () => {
    expect(m.isFiniteNumber(NaN)).toBe(false);
    expect(m.isFiniteNumber('1')).toBe(false);
    expect(m.isFiniteNumber(3)).toBe(true);
  });
});

describe('toMicros', () => {
  test('whole and fractional dollars convert exactly', () => {
    expect(m.toMicros(0)).toBe(0);
    expect(m.toMicros(1)).toBe(1000000);
    expect(m.toMicros(12.345678)).toBe(12345678);
    expect(m.toMicros(0.1 + 0.2)).toBe(300000);
  });

  test('0.000001 USD is exactly 1 micro', () => {
    expect(m.toMicros(0.000001)).toBe(1);
  });

  test('half-up boundary at 0.5 micro', () => {
    expect(m.toMicros(0.0000005)).toBe(1);
    expect(m.toMicros(0.0000004)).toBe(0);
    expect(m.toMicros(0.0000004999)).toBe(0);
  });

  test('1.5 micro rounds to 2 and 2.5 micro rounds to 3', () => {
    expect(m.toMicros(0.0000015)).toBe(2);
    expect(m.toMicros(0.0000025)).toBe(3);
  });

  test('negative values round half away from zero', () => {
    expect(m.toMicros(-0.0000005)).toBe(-1);
    expect(m.toMicros(-0.0000015)).toBe(-2);
    expect(m.toMicros(-1.5)).toBe(-1500000);
  });

  test('tiny negative amount rounds to +0, not -0', () => {
    expect(Object.is(m.toMicros(-0.0000004), 0)).toBe(true);
  });
});

describe('guard failures', () => {
  test('toMicros rejects NaN and Infinity with RangeError', () => {
    expect(() => m.toMicros(NaN)).toThrow(RangeError);
    expect(() => m.toMicros(Infinity)).toThrow(RangeError);
  });

  test('toMicros rejects non-number input with TypeError', () => {
    expect(() => m.toMicros('1')).toThrow(TypeError);
  });

  test('toMicros rejects results outside the safe integer range', () => {
    expect(() => m.toMicros(1e300)).toThrow(RangeError);
  });

  test('fromMicros rejects non-integers, unsafe integers, and non-numbers', () => {
    expect(() => m.fromMicros(1.5)).toThrow(RangeError);
    expect(() => m.fromMicros(NaN)).toThrow(RangeError);
    expect(() => m.fromMicros(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
    expect(() => m.fromMicros('5')).toThrow(TypeError);
  });

  test('mulMicros rejects non-finite factor, non-integer micros, unsafe results', () => {
    expect(() => m.mulMicros(10, NaN)).toThrow(RangeError);
    expect(() => m.mulMicros(1.5, 2)).toThrow(RangeError);
    expect(() => m.mulMicros(Number.MAX_SAFE_INTEGER, 2)).toThrow(RangeError);
    expect(() => m.mulMicros(10, '2')).toThrow(TypeError);
  });

  test('applyMargin rejects marginRatio outside [0, 1) and non-integer micros', () => {
    expect(() => m.applyMargin(100, 1)).toThrow(RangeError);
    expect(() => m.applyMargin(100, -0.1)).toThrow(RangeError);
    expect(() => m.applyMargin(100, NaN)).toThrow(RangeError);
    expect(() => m.applyMargin(1.5, 0.1)).toThrow(RangeError);
  });
});

describe('fromMicros', () => {
  test('formats micros as an exact 6-digit decimal string', () => {
    expect(m.fromMicros(0)).toBe('0.000000');
    expect(m.fromMicros(1)).toBe('0.000001');
    expect(m.fromMicros(1500000)).toBe('1.500000');
  });

  test('negative values keep a leading minus sign', () => {
    expect(m.fromMicros(-1)).toBe('-0.000001');
    expect(m.fromMicros(-2500000)).toBe('-2.500000');
  });

  test('largest safe integer formats without float error', () => {
    expect(m.fromMicros(Number.MAX_SAFE_INTEGER)).toBe('9007199254.740991');
  });
});

describe('mulMicros', () => {
  test('exact multiplication returns integer micros', () => {
    expect(m.mulMicros(1000000, 1.5)).toBe(1500000);
    expect(m.mulMicros(5, 0)).toBe(0);
  });

  test('half-up rounding on the product', () => {
    expect(m.mulMicros(1, 0.5)).toBe(1);
    expect(m.mulMicros(3, 0.5)).toBe(2);
    expect(m.mulMicros(7, 0.1)).toBe(1);
  });

  test('negative products round half away from zero', () => {
    expect(m.mulMicros(-3, 0.5)).toBe(-2);
  });
});

describe('applyMargin', () => {
  test('gross-up so margin is marginRatio of the final price', () => {
    expect(m.applyMargin(750000, 0.25)).toBe(1000000);
    expect(m.applyMargin(3, 0.5)).toBe(6);
    expect(m.applyMargin(1000000, 0.9)).toBe(10000000);
  });

  test('half-up rounding on the grossed-up value', () => {
    expect(m.applyMargin(1, 0.5)).toBe(2);
  });

  test('zero cost and zero margin are identity or zero', () => {
    expect(m.applyMargin(0, 0.9)).toBe(0);
    expect(m.applyMargin(100, 0)).toBe(100);
  });

  test('negative cost keeps sign and rounds half away from zero', () => {
    expect(m.applyMargin(-750000, 0.25)).toBe(-1000000);
  });
});
```

- [ ] **Step 2: Run the test file and confirm it fails for the right reason**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
npx jest orchestrator/test/money-math.test.js --verbose
```

Expected: the existing `round2 and isFiniteNumber` tests pass; every test that calls `toMicros`, `fromMicros`, `mulMicros`, or `applyMargin` fails with `TypeError: m.toMicros is not a function` (or the equivalent for the other names). Summary line shows failures and no syntax errors. If the suite fails to load at all, fix the test file before continuing.

- [ ] **Step 3: Do not commit yet.** The red state is committed together with the implementation in Task 2 so that every commit on this branch is green.

---

## Task 2: Implement the helpers (TDD green)

**Files:**
- Modify: `E:\repos\AALS\orchestrator\money-math.js`

- [ ] **Step 1: Replace the file contents with the full implementation**

Write exactly this content to `E:\repos\AALS\orchestrator\money-math.js` (ASCII only, UTF-8 without BOM):

```javascript
'use strict';

// Money in this module is integer micro-dollars: 1 micro = 1e-6 USD.
// Rounding is half away from zero (-1.5 -> -2, 1.5 -> 2, -0.5 -> -1).
// Math.floor(x + 0.5) is NOT used: it is wrong for large odd integers and
// for values just below .5 that the float product pushes up.
// Each product is rounded to 15 significant digits first to strip binary
// noise (e.g. 0.0000005 * 1e6 may be 0.49999999999999994).

const MICROS_PER_USD = 1000000;

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function assertNumber(value, name) {
  if (typeof value !== 'number') {
    throw new TypeError(name + ' must be a number');
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(name + ' must be finite');
  }
}

function assertSafeMicros(value, name) {
  if (typeof value !== 'number') {
    throw new TypeError(name + ' must be a number');
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(name + ' must be a safe integer micro-dollar value');
  }
}

function roundHalfAwayFromZero(x, name) {
  const c = Number(x.toPrecision(15));
  const abs = Math.abs(c);
  const floor = Math.floor(abs);
  const r = abs - floor >= 0.5 ? floor + 1 : floor;
  if (!Number.isSafeInteger(r)) {
    throw new RangeError(name + ' result is outside the safe integer range');
  }
  if (r === 0) {
    return 0;
  }
  return c < 0 ? -r : r;
}

function toMicros(usd) {
  assertNumber(usd, 'usd');
  return roundHalfAwayFromZero(usd * MICROS_PER_USD, 'toMicros');
}

function fromMicros(micros) {
  assertSafeMicros(micros, 'micros');
  const sign = micros < 0 ? '-' : '';
  const abs = Math.abs(micros);
  const frac = abs % MICROS_PER_USD;
  const whole = (abs - frac) / MICROS_PER_USD;
  return sign + String(whole) + '.' + String(frac).padStart(6, '0');
}

function mulMicros(micros, factor) {
  assertSafeMicros(micros, 'micros');
  assertNumber(factor, 'factor');
  return roundHalfAwayFromZero(micros * factor, 'mulMicros');
}

function applyMargin(micros, marginRatio) {
  assertSafeMicros(micros, 'micros');
  assertNumber(marginRatio, 'marginRatio');
  if (marginRatio < 0 || marginRatio >= 1) {
    throw new RangeError('marginRatio must be >= 0 and < 1');
  }
  return roundHalfAwayFromZero(micros / (1 - marginRatio), 'applyMargin');
}

module.exports = { round2, isFiniteNumber, toMicros, fromMicros, mulMicros, applyMargin };
```

Notes for the implementer:
- `MICROS_PER_USD` is intentionally not exported (the seam is the four helpers plus the two existing exports).
- `roundHalfAwayFromZero` works on `abs` with `floor` and a `>= 0.5` comparison on the fractional part. `abs - floor` is exact for doubles, which is why this form is used instead of `Math.floor(x + 0.5)` (for large odd integers `x + 0.5` is a tie that ties-to-even can round up).
- `if (r === 0) return 0;` removes the sign of negative zero so `Object.is(..., 0)` holds.

- [ ] **Step 2: Run the new test file and confirm all green**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
npx jest orchestrator/test/money-math.test.js --verbose
```

Expected: every test in `money-math.test.js` passes. Summary line reads `Tests:  N passed, N total` with `0 failed`, where N is the count of `test(` blocks in the file (34). Suite line reads `Test Suites: 1 passed, 1 total`.

If a rounding-boundary test fails, do not change the expected value in the test. Print the intermediate with `node -e "const x = 0.0000005*1000000; console.log(x, Number(x.toPrecision(15)))"` (run from `E:\repos\AALS`) and fix the implementation.

- [ ] **Step 3: Confirm the file is ASCII only**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
Select-String -Path orchestrator/money-math.js,orchestrator/test/money-math.test.js -Pattern '[^\x00-\x7F]'
```

Expected: no output (zero matches). Any match must be replaced with an ASCII equivalent before continuing.

---

## Task 3: Regression check and commit

**Files:** none modified in this task.

- [ ] **Step 1: Run the full Jest suite**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
npm test
```

Expected: `Test Suites` and `Tests` summary with `0 failed`. Because no caller imports the new exports, the result should match the pre-change baseline plus the 34 new tests. Read the actual summary output; a zero exit code alone is not enough. If any suite that was green before now fails, stop and investigate: the only change is additive exports plus the two existing functions, which are untouched.

- [ ] **Step 2: Confirm the branch is not main**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
git branch --show-current
```

Expected output: a feature branch name (current branch at plan time is `feat/ouroboros-console`). If the output is `main` or `master`, create a feature branch first with `git switch -c feat/ras-money-micros` and continue on it.

- [ ] **Step 3: Stage and commit the two files only**

Command (PowerShell, from `E:\repos\AALS`):

```powershell
git add orchestrator/money-math.js orchestrator/test/money-math.test.js
git commit -m @'
feat(money): add integer micro-dollar helpers

Add toMicros, fromMicros, mulMicros and applyMargin to money-math.js.
Results are safe integer micro-dollars with half away from zero rounding;
inputs are guarded and throw on non-finite, non-integer or unsafe values.
fromMicros returns an exact 6-digit decimal string for display.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

Expected: one commit created touching exactly `orchestrator/money-math.js` and `orchestrator/test/money-math.test.js`. Verify with `git show --stat HEAD`. The plan document itself is not committed by this task.

- [ ] **Step 4: Do not push.** Push is out of scope for this plan; the owner pushes after the wave completes.

---

## Done criteria

- `orchestrator/money-math.js` exports `round2`, `isFiniteNumber` (unchanged), `toMicros`, `fromMicros`, `mulMicros`, `applyMargin` with the signatures in the seam table.
- `orchestrator/test/money-math.test.js` passes (34 tests) and `npm test` shows no new failures.
- Both files are ASCII only.
- Exactly one commit on the feature branch touches those two files.

## Rollback

`git revert <commit-sha>` restores the prior two-export module. No data, schema, or caller is affected, so rollback is a single revert with no migration.
