# Organic Loaders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the 20 ouroboros-inspired indeterminate loaders from the Claude Design handoff into the Ourobores Electron app as reusable React SVG/CSS components, user-selectable in Settings, wired into the boot LoadingScreen, the per-stage active indicator, and the general running indicator.

**Architecture:** A single namespaced stylesheet (`OrganicLoaders.css`) holds all 20 animations; one presentational component (`OrganicLoader.jsx`) renders the shape for a given loader id at any size. A pure-logic registry module (`loaderRegistry.js`, unit-tested) is the single source of truth for the 20 ids/labels/validation; a thin storage helper (`loaderStorage.js`) persists the user's choice in `localStorage` (mirrors the existing `loadAISettings` pattern). `App.jsx` holds the selected id in state and threads it to all three surfaces and the Settings picker.

**Tech Stack:** React 18 (Vite renderer, native ESM), plain CSS, Jest 29 + babel-jest (node env, no jsdom -- pure-function tests only), Electron 31.

**Source design:** `.design-import/project/Organic Loaders.html` (20 loaders), `.design-import/README.md`, `.design-import/chats/chat1.md`. Intent: monochrome, organic, indeterminate, fits a square cell. Design medium is a throwaway prototype; recreate the visual output, do not copy its DOM.

**Critical port note (read before Task 2/3):** The prototype HTML has broken descendant selectors -- the `lNN` id-class sits on the *same* element the CSS targets as an *ancestor* (`.l02 path` vs `<path class="l02">`; same bug in l03, l06, l08, l13, l17, l19). A verbatim copy leaves those loaders frozen. This plan **normalizes the convention**: the `lNN` class always goes on the outer container (`<svg>` or `<div>`), and inner shapes are addressed by descendant selectors. The CSS and JSX below already encode the fix -- use them as written.

**Encoding (project rule):** ASCII only. No em-dashes/en-dashes/smart quotes in any file. The prototype's CSS comments use em-dashes; the ported CSS below uses `--`.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `app/src/loaderRegistry.js` (Create) | Pure data + validation: `LOADERS` (20 entries), `LOADER_IDS`, `DEFAULT_LOADER_ID`, `isValidLoaderId`, `normalizeLoaderId`. No DOM, no React. Single source of truth. |
| `app/src/loaderRegistry.test.js` (Create) | Unit tests for the registry (count, id shape/uniqueness, validation, normalization). |
| `app/src/OrganicLoaders.css` (Create) | All 20 animations + shared wrapper styles, namespaced under `.organic-loader`, keyframes prefixed `ol-`. |
| `app/src/OrganicLoader.jsx` (Create) | `<OrganicLoader name size className title />` -- renders the shape for one id at one size. Imports the CSS once. |
| `app/src/loaderStorage.js` (Create) | `loadLoaderId()` / `saveLoaderId(id)` over `localStorage` key `aal.loaderId`, normalized through the registry. |
| `app/src/Settings.jsx` (Modify) | Add a "Loaders" tab: a grid of all 20 live previews; clicking one selects it. Lifts choice via `onLoaderChange`. |
| `app/src/Settings.css` (Modify) | Styles for the loader picker grid + selected state. |
| `app/src/App.jsx` (Modify) | Hold `loaderId` state (init from `loadLoaderId()`); pass to `LoadingScreen`, the stage list, the running indicator, and `Settings`. |
| `app/src/App.css` (Modify) | Styles for the per-stage loader slot and the running indicator row. |
| `app/src/LoadingScreen.jsx` (Modify) | Render `<OrganicLoader>` inside the existing accelerating-spin / expand wrapper instead of the `<img>`. |

**Decomposition rationale:** Logic that can be tested without a DOM (the registry) is isolated so it gets real TDD. The component and CSS are presentational and verified by running the app (no jsdom in this repo). Storage is a 6-line wrapper kept separate so the registry stays DOM-free and importable in node tests.

---

## Conventions used by every loader (reference for Task 3)

- Outer container carries the `lNN` class. Inner shapes carry part-classes only (`stroke`, `r1`, `a`, `b`, `o`, `i`, `ring`, `flow`, `drop`, `glow`, `s1`..`s6`, `sweep`).
- SVG loaders use `viewBox="-52 -52 104 104"` (centred at 0,0) unless noted (l09 uses `0 0 120 120`; l18's inner svg is `0 0 156 104`).
- Strokes inherit color via `stroke: currentColor`; fills use `fill="currentColor"`. The `.organic-loader` wrapper sets `color`, so loaders are monochrome but themeable.
- Size: the wrapper is `size x size`; an inner box fixed at 104px is scaled by `--ol-scale = size/104`. Default size 104.

---

## Task 1: Loader registry (pure logic, TDD)

**Files:**
- Create: `app/src/loaderRegistry.js`
- Test: `app/src/loaderRegistry.test.js`

- [x] **Step 1: Write the failing test**

```javascript
// app/src/loaderRegistry.test.js
const {
  LOADERS,
  LOADER_IDS,
  DEFAULT_LOADER_ID,
  isValidLoaderId,
  normalizeLoaderId,
} = require('./loaderRegistry');

describe('LOADERS registry', () => {
  test('has exactly 20 loaders', () => {
    expect(LOADERS).toHaveLength(20);
  });

  test('every id matches lNN and is unique', () => {
    const ids = LOADERS.map(l => l.id);
    ids.forEach(id => expect(id).toMatch(/^l\d{2}$/));
    expect(new Set(ids).size).toBe(20);
  });

  test('every loader has a non-empty label', () => {
    LOADERS.forEach(l => expect(typeof l.label === 'string' && l.label.length > 0).toBe(true));
  });

  test('LOADER_IDS mirrors LOADERS order', () => {
    expect(LOADER_IDS).toEqual(LOADERS.map(l => l.id));
  });

  test('DEFAULT_LOADER_ID is a valid id', () => {
    expect(LOADER_IDS).toContain(DEFAULT_LOADER_ID);
  });
});

describe('isValidLoaderId', () => {
  test('true for a known id', () => { expect(isValidLoaderId('l01')).toBe(true); });
  test('false for an unknown id', () => { expect(isValidLoaderId('l21')).toBe(false); });
  test('false for null/undefined/non-string', () => {
    expect(isValidLoaderId(null)).toBe(false);
    expect(isValidLoaderId(undefined)).toBe(false);
    expect(isValidLoaderId(7)).toBe(false);
  });
});

describe('normalizeLoaderId', () => {
  test('returns a valid id unchanged', () => { expect(normalizeLoaderId('l07')).toBe('l07'); });
  test('falls back to default for an invalid id', () => {
    expect(normalizeLoaderId('nope')).toBe(DEFAULT_LOADER_ID);
    expect(normalizeLoaderId(undefined)).toBe(DEFAULT_LOADER_ID);
  });
});
```

- [x] **Step 2: Run the test to verify it fails**

Run: `npx jest app/src/loaderRegistry.test.js --no-coverage`
Expected: FAIL with "Cannot find module './loaderRegistry'".

- [x] **Step 3: Write the implementation**

```javascript
// app/src/loaderRegistry.js
// ESM named exports (Vite serves source as native ESM; babel-jest down-compiles
// to CommonJS for require() in tests -- same pattern as loadingProgress.js).
export const LOADERS = [
  { id: 'l01', label: 'Ouroboros Arc' },
  { id: 'l02', label: 'Serpentine' },
  { id: 'l03', label: 'Breathing Rings' },
  { id: 'l04', label: 'Orbiting Comet' },
  { id: 'l05', label: 'Coiling Spiral' },
  { id: 'l06', label: 'Ring of Scales' },
  { id: 'l07', label: 'Liquid Wobble' },
  { id: 'l08', label: 'Chasing Arcs' },
  { id: 'l09', label: 'Segmented Snake' },
  { id: 'l10', label: 'Conic Sweep' },
  { id: 'l11', label: 'Ripple Rings' },
  { id: 'l12', label: 'Vine Tendril' },
  { id: 'l13', label: 'Pulsing Dots' },
  { id: 'l14', label: 'Yin-Yang Swirl' },
  { id: 'l15', label: 'Twisting Ribbon' },
  { id: 'l16', label: 'Droplet Orbit' },
  { id: 'l17', label: 'Nested Arcs' },
  { id: 'l18', label: 'Sine Wave' },
  { id: 'l19', label: 'Heartbeat Ring' },
  { id: 'l20', label: 'Dash River' },
];

export const LOADER_IDS = LOADERS.map(l => l.id);

export const DEFAULT_LOADER_ID = 'l01';

export function isValidLoaderId(id) {
  return typeof id === 'string' && LOADER_IDS.includes(id);
}

export function normalizeLoaderId(id) {
  return isValidLoaderId(id) ? id : DEFAULT_LOADER_ID;
}
```

- [x] **Step 4: Run the test to verify it passes**

Run: `npx jest app/src/loaderRegistry.test.js --no-coverage`
Expected: PASS, all tests green.

- [x] **Step 5: Commit**

```bash
git add app/src/loaderRegistry.js app/src/loaderRegistry.test.js
git commit -m "feat(app): add organic loader registry with 20 ids and validation"
```

---

## Task 2: Loader stylesheet (all 20 animations)

**Files:**
- Create: `app/src/OrganicLoaders.css`

No unit test (CSS has no runtime surface in node). Verified visually in Task 9.

- [x] **Step 1: Create the stylesheet**

Write exactly this content. Every selector is scoped under `.organic-loader`; keyframes are prefixed `ol-` to avoid clashing with the existing `aal-spin`.

```css
/* app/src/OrganicLoaders.css */
/* 20 indeterminate loaders ported from the Claude Design handoff. */
/* Convention: lNN class on the outer container; inner shapes use part-classes. */

.organic-loader {
  display: inline-grid;
  place-items: center;
  color: var(--ink, #f2f0ec);
  line-height: 0;
}
.organic-loader-inner {
  width: 104px;
  height: 104px;
  display: grid;
  place-items: center;
  transform: scale(var(--ol-scale, 1));
}
.organic-loader svg { display: block; overflow: visible; }
.organic-loader .stroke { fill: none; stroke: currentColor; stroke-linecap: round; }

@keyframes ol-spin { to { transform: rotate(360deg); } }

/* 01 -- Ouroboros arc: a single open ring chasing its own tail */
.organic-loader .l01 { animation: ol-spin 1.7s cubic-bezier(.6,.05,.4,.95) infinite; }

/* 02 -- Serpentine: dash travels around the ring like a swimming snake */
.organic-loader .l02 .snake {
  stroke-dasharray: 70 230;
  animation: ol-snake02 2.2s ease-in-out infinite;
}
@keyframes ol-snake02 {
  0%   { stroke-dashoffset: 300; stroke-dasharray: 30 270; }
  50%  { stroke-dasharray: 130 170; }
  100% { stroke-dashoffset: 0;   stroke-dasharray: 30 270; }
}

/* 03 -- Breathing concentric rings */
.organic-loader .l03 circle { transform-origin: center; transform-box: fill-box; }
.organic-loader .l03 .r1 { animation: ol-breathe 2.4s ease-in-out infinite; }
.organic-loader .l03 .r2 { animation: ol-breathe 2.4s ease-in-out infinite .25s; }
.organic-loader .l03 .r3 { animation: ol-breathe 2.4s ease-in-out infinite .5s; }
@keyframes ol-breathe {
  0%, 100% { transform: scale(.72); opacity: .25; }
  50%      { transform: scale(1);  opacity: 1; }
}

/* 04 -- Orbiting comet with fading tail */
.organic-loader .l04 { animation: ol-spin 1.5s cubic-bezier(.45,0,.55,1) infinite; }
.organic-loader .l04 path { stroke-dasharray: 40 260; animation: ol-tail04 1.5s ease-in-out infinite; }
@keyframes ol-tail04 {
  0%,100% { stroke-dasharray: 18 282; }
  50%     { stroke-dasharray: 60 240; }
}

/* 05 -- Coiling spiral rotating */
.organic-loader .l05 { animation: ol-spin 2.6s linear infinite; }
.organic-loader .l05 path { stroke-dasharray: 8 10; animation: ol-dashflow 1.4s linear infinite; }
@keyframes ol-dashflow { to { stroke-dashoffset: -36; } }

/* 06 -- Ring of scales (dashes) rolling around */
.organic-loader .l06 .ring {
  stroke-dasharray: 6 11.2;
  animation: ol-roll06 1.8s linear infinite, ol-spin 6s linear infinite;
}
@keyframes ol-roll06 { to { stroke-dashoffset: -68; } }

/* 07 -- Liquid wobble blob */
.organic-loader .l07 { animation: ol-spin 6s linear infinite; }
.organic-loader .l07 path { animation: ol-morph07 3s ease-in-out infinite; }
@keyframes ol-morph07 {
  0%,100% { d: path("M0,-46 C26,-46 46,-26 46,0 C46,26 26,46 0,46 C-26,46 -46,26 -46,0 C-46,-26 -26,-46 0,-46 Z"); }
  50%     { d: path("M0,-40 C30,-44 44,-22 40,2 C44,28 22,42 0,46 C-28,44 -44,22 -40,-2 C-44,-30 -22,-42 0,-40 Z"); }
}

/* 08 -- Two arcs chasing each other */
.organic-loader .l08 .a { animation: ol-spin 1.4s cubic-bezier(.65,0,.35,1) infinite; }
.organic-loader .l08 .b { animation: ol-spin 1.4s cubic-bezier(.65,0,.35,1) infinite reverse; }

/* 09 -- Segmented snake chain on a circular path */
.organic-loader .l09 circle {
  offset-path: path("M60,14 A46,46 0 1,1 59.99,14");
  animation: ol-orbit09 2.4s cubic-bezier(.5,.1,.5,.9) infinite;
}
.organic-loader .l09 .s1 { animation-delay: 0s; }
.organic-loader .l09 .s2 { animation-delay: -.18s; }
.organic-loader .l09 .s3 { animation-delay: -.36s; }
.organic-loader .l09 .s4 { animation-delay: -.54s; }
.organic-loader .l09 .s5 { animation-delay: -.72s; }
.organic-loader .l09 .s6 { animation-delay: -.9s; }
@keyframes ol-orbit09 { to { offset-distance: 100%; } }

/* 10 -- Conic sweep masked into a ring */
.organic-loader .l10 .sweep {
  width: 104px; height: 104px; border-radius: 50%;
  background: conic-gradient(from 0deg, rgba(242,240,236,0) 0deg, currentColor 300deg, rgba(242,240,236,0) 360deg);
  -webkit-mask: radial-gradient(circle, transparent 38px, #000 39px, #000 50px, transparent 51px);
          mask: radial-gradient(circle, transparent 38px, #000 39px, #000 50px, transparent 51px);
  animation: ol-spin 1.3s linear infinite;
}

/* 11 -- Expanding ripple rings */
.organic-loader .l11 { position: relative; width: 104px; height: 104px; }
.organic-loader .l11 span {
  position: absolute; inset: 0; margin: auto; width: 14px; height: 14px;
  border: 2px solid currentColor; border-radius: 50%;
  animation: ol-ripple11 2.4s cubic-bezier(.2,.6,.3,1) infinite;
}
.organic-loader .l11 span:nth-child(2) { animation-delay: .8s; }
.organic-loader .l11 span:nth-child(3) { animation-delay: 1.6s; }
@keyframes ol-ripple11 {
  0%   { width: 14px; height: 14px; opacity: 1; }
  100% { width: 104px; height: 104px; opacity: 0; }
}

/* 12 -- Vine/tendril growing then receding around ring */
.organic-loader .l12 { animation: ol-spin 4s linear infinite; }
.organic-loader .l12 path { stroke-dasharray: 289; animation: ol-grow12 2.6s cubic-bezier(.6,0,.4,1) infinite; }
@keyframes ol-grow12 {
  0%   { stroke-dashoffset: 289; }
  55%  { stroke-dashoffset: 0; }
  100% { stroke-dashoffset: -289; }
}

/* 13 -- Pulsing dot ring, staggered (dots generated in JSX) */
.organic-loader .l13 circle { transform-origin: center; transform-box: fill-box; animation: ol-pop13 1.5s ease-in-out infinite; }
@keyframes ol-pop13 {
  0%,100% { transform: scale(.45); opacity: .3; }
  40%     { transform: scale(1);  opacity: 1; }
}

/* 14 -- Yin-yang style swirling halves */
.organic-loader .l14 { animation: ol-spin 1.8s cubic-bezier(.5,.1,.5,.9) infinite; }

/* 15 -- Twisting ribbon (two phased arcs) */
.organic-loader .l15 { animation: ol-spin 3s linear infinite; }
.organic-loader .l15 path { stroke-dasharray: 90 200; animation: ol-weave15 2s ease-in-out infinite; }
@keyframes ol-weave15 {
  0%,100% { stroke-dashoffset: 0; }
  50%     { stroke-dashoffset: 145; }
}

/* 16 -- Droplet orbit (single bead with trailing arc) */
.organic-loader .l16 { animation: ol-spin 1.25s cubic-bezier(.7,0,.3,1) infinite; }

/* 17 -- Nested counter-rotating arcs */
.organic-loader .l17 .o { animation: ol-spin 2.2s cubic-bezier(.55,0,.45,1) infinite; }
.organic-loader .l17 .i { animation: ol-spin 1.5s cubic-bezier(.55,0,.45,1) infinite reverse; }

/* 18 -- Sine wave traveling across a circle (mask) */
.organic-loader .l18 {
  position: relative; width: 104px; height: 104px; border-radius: 50%;
  -webkit-mask: radial-gradient(circle, #000 51px, transparent 52px);
          mask: radial-gradient(circle, #000 51px, transparent 52px);
  overflow: hidden;
}
.organic-loader .l18 svg { position: absolute; top: 50%; left: 0; transform: translateY(-50%); }
.organic-loader .l18 path { animation: ol-wave18 1.6s linear infinite; }
@keyframes ol-wave18 { to { transform: translateX(-52px); } }

/* 19 -- Heartbeat / breathing single ring */
.organic-loader .l19 circle { transform-origin: center; transform-box: fill-box; animation: ol-beat19 1.6s cubic-bezier(.6,0,.4,1) infinite; }
.organic-loader .l19 .glow { animation: ol-beatglow19 1.6s cubic-bezier(.6,0,.4,1) infinite; }
@keyframes ol-beat19 {
  0%,100% { transform: scale(.78); }
  30%     { transform: scale(1.02); }
  45%     { transform: scale(.9); }
  60%     { transform: scale(1); }
}
@keyframes ol-beatglow19 {
  0%,100% { opacity: .12; transform: scale(.78); }
  30%     { opacity: .35; transform: scale(1.02); }
}

/* 20 -- Flowing dash river around an organic wobble loop */
.organic-loader .l20 { animation: ol-wob20 5s ease-in-out infinite; }
.organic-loader .l20 .flow { stroke-dasharray: 14 16; animation: ol-dashflow20 1.2s linear infinite; }
@keyframes ol-dashflow20 { to { stroke-dashoffset: -60; } }
@keyframes ol-wob20 {
  0%,100% { transform: rotate(0deg) scale(1); }
  50%     { transform: rotate(8deg) scale(.96); }
}

@media (prefers-reduced-motion: reduce) {
  .organic-loader * { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; }
}
```

- [x] **Step 2: Commit**

```bash
git add app/src/OrganicLoaders.css
git commit -m "feat(app): add namespaced stylesheet for 20 organic loaders"
```

---

## Task 3: OrganicLoader component

**Files:**
- Create: `app/src/OrganicLoader.jsx`

No unit test (no jsdom; rendering verified in Task 9). The id->shape mapping defends against bad input by delegating unknown ids to `normalizeLoaderId`.

- [x] **Step 1: Create the component**

```jsx
// app/src/OrganicLoader.jsx
import { normalizeLoaderId } from './loaderRegistry';
import './OrganicLoaders.css';

const BASE = 104;

export default function OrganicLoader({ name = 'l01', size = 104, className = '', title = 'Loading' }) {
  const id = normalizeLoaderId(name);
  const scale = size / BASE;
  return (
    <span
      className={`organic-loader ${className}`.trim()}
      style={{ width: size, height: size }}
      role="img"
      aria-label={title}
    >
      <span className="organic-loader-inner" style={{ '--ol-scale': scale }}>
        {shapeFor(id)}
      </span>
    </span>
  );
}

function shapeFor(id) {
  switch (id) {
    case 'l01':
      return (
        <svg className="l01" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke" strokeWidth="6" d="M40,-23 A46,46 0 1,1 12,-44" />
        </svg>
      );
    case 'l02':
      return (
        <svg className="l02" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke" strokeWidth="2" opacity=".12" r="46" />
          <path className="stroke snake" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" />
        </svg>
      );
    case 'l03':
      return (
        <svg className="l03" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke r3" strokeWidth="3" r="46" />
          <circle className="stroke r2" strokeWidth="3" r="46" />
          <circle className="stroke r1" strokeWidth="3" r="46" />
        </svg>
      );
    case 'l04':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l04"><path className="stroke" strokeWidth="6" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l05':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l05"><path className="stroke" strokeWidth="4"
            d="M0,0 m0,-4 a4,4 0 1,1 -0.1,0 M0,0 m0,-13 a13,13 0 1,1 -0.1,0 M0,0 m0,-23 a23,23 0 1,1 -0.1,0 M0,0 m0,-34 a34,34 0 1,1 -0.1,0 M0,0 m0,-45 a45,45 0 1,1 -0.1,0" /></g>
        </svg>
      );
    case 'l06':
      return (
        <svg className="l06" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke ring" strokeWidth="8" r="43" />
        </svg>
      );
    case 'l07':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l07"><path className="stroke" strokeWidth="5"
            d="M0,-46 C26,-46 46,-26 46,0 C46,26 26,46 0,46 C-26,46 -46,26 -46,0 C-46,-26 -26,-46 0,-46 Z" /></g>
        </svg>
      );
    case 'l08':
      return (
        <svg className="l08" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke a" strokeWidth="5" d="M0,-44 A44,44 0 0,1 38,22" />
          <path className="stroke b" strokeWidth="5" d="M0,44 A44,44 0 0,1 -38,-22" />
        </svg>
      );
    case 'l09':
      return (
        <svg className="l09" width="104" height="104" viewBox="0 0 120 120">
          <circle className="s1" r="7"   fill="currentColor" />
          <circle className="s2" r="6.2" fill="currentColor" />
          <circle className="s3" r="5.4" fill="currentColor" />
          <circle className="s4" r="4.6" fill="currentColor" />
          <circle className="s5" r="3.8" fill="currentColor" />
          <circle className="s6" r="3"   fill="currentColor" />
        </svg>
      );
    case 'l10':
      return <div className="l10"><div className="sweep" /></div>;
    case 'l11':
      return <div className="l11"><span /><span /><span /></div>;
    case 'l12':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l12"><path className="stroke" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l13': {
      const N = 12, R = 40;
      const dots = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2 - Math.PI / 2;
        return (
          <circle
            key={i}
            cx={(Math.cos(a) * R).toFixed(2)}
            cy={(Math.sin(a) * R).toFixed(2)}
            r="4.5"
            fill="currentColor"
            style={{ animationDelay: `${(-(i / N) * 1.5).toFixed(3)}s` }}
          />
        );
      });
      return <svg className="l13" width="104" height="104" viewBox="-52 -52 104 104">{dots}</svg>;
    }
    case 'l14':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l14">
            <path className="stroke" strokeWidth="6" d="M0,-44 A22,22 0 0,1 0,0 A22,22 0 0,0 0,44 A44,44 0 0,0 0,-44 Z" />
          </g>
        </svg>
      );
    case 'l15':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l15"><path className="stroke" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l16':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l16">
            <path className="stroke" strokeWidth="4" opacity=".5" d="M0,-44 A44,44 0 0,1 31,31" />
            <circle className="drop" cx="0" cy="-44" r="7" fill="currentColor" />
          </g>
        </svg>
      );
    case 'l17':
      return (
        <svg className="l17" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke o" strokeWidth="5" d="M0,-46 A46,46 0 0,1 40,23" />
          <path className="stroke i" strokeWidth="5" d="M0,-28 A28,28 0 0,1 -24,14" />
        </svg>
      );
    case 'l18':
      return (
        <div className="l18">
          <svg width="156" height="104" viewBox="0 0 156 104">
            <path className="stroke" strokeWidth="5"
              d="M0,52 Q13,20 26,52 T52,52 T78,52 T104,52 T130,52 T156,52" />
          </svg>
        </div>
      );
    case 'l19':
      return (
        <svg className="l19" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke glow" strokeWidth="10" r="40" opacity=".15" />
          <circle className="stroke" strokeWidth="5" r="40" />
        </svg>
      );
    case 'l20':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l20">
            <path className="stroke" strokeWidth="2" opacity=".12"
              d="M0,-44 C24,-46 48,-22 44,2 C46,26 22,46 0,44 C-26,46 -46,24 -44,-2 C-46,-26 -24,-46 0,-44 Z" />
            <path className="stroke flow" strokeWidth="5"
              d="M0,-44 C24,-46 48,-22 44,2 C46,26 22,46 0,44 C-26,46 -46,24 -44,-2 C-46,-26 -24,-46 0,-44 Z" />
          </g>
        </svg>
      );
    default:
      return shapeFor('l01');
  }
}
```

- [x] **Step 2: Commit**

```bash
git add app/src/OrganicLoader.jsx
git commit -m "feat(app): add OrganicLoader component rendering all 20 shapes"
```

---

## Task 4: Selection storage + App state wiring

**Files:**
- Create: `app/src/loaderStorage.js`
- Modify: `app/src/App.jsx:1-7` (imports), `app/src/App.jsx:44` (state)

No unit test for `loaderStorage` (touches `localStorage`, unavailable in node env -- same reason `saveAISettings` is untested). The risky logic (`normalizeLoaderId`) is already covered by Task 1.

- [x] **Step 1: Create the storage helper**

```javascript
// app/src/loaderStorage.js
import { normalizeLoaderId, DEFAULT_LOADER_ID } from './loaderRegistry';

const LOADER_STORAGE_KEY = 'aal.loaderId';

export function loadLoaderId() {
  try {
    return normalizeLoaderId(localStorage.getItem(LOADER_STORAGE_KEY));
  } catch {
    return DEFAULT_LOADER_ID;
  }
}

export function saveLoaderId(id) {
  localStorage.setItem(LOADER_STORAGE_KEY, normalizeLoaderId(id));
}
```

- [x] **Step 2: Add the import to App.jsx**

In `app/src/App.jsx`, after line 6 (`import LoadingScreen from './LoadingScreen';`), add:

```jsx
import OrganicLoader from './OrganicLoader';
import { loadLoaderId, saveLoaderId } from './loaderStorage';
```

- [x] **Step 3: Add loaderId state**

In `app/src/App.jsx`, immediately after line 44 (`const [loadingDone, setLoadingDone] = useState(false);`), add:

```jsx
  const [loaderId, setLoaderId] = useState(() => loadLoaderId());

  function handleLoaderChange(id) {
    setLoaderId(id);
    saveLoaderId(id);
  }
```

- [x] **Step 4: Verify the app still builds**

Run: `npm --prefix app run build`
Expected: Vite build completes, exit 0 (no missing-import or syntax errors).

- [x] **Step 5: Commit**

```bash
git add app/src/loaderStorage.js app/src/App.jsx
git commit -m "feat(app): persist and thread selected loader id in App state"
```

---

## Task 5: Settings "Loaders" tab (picker)

**Files:**
- Modify: `app/src/Settings.jsx:58-96` (tabs + body + props), `app/src/Settings.css` (append)

- [x] **Step 1: Accept loader props on the Settings component**

In `app/src/Settings.jsx`, change the default export signature (line 58) from:

```jsx
export default function Settings({ onClose, theme, accent, onThemeChange, onAccentChange }) {
```

to:

```jsx
export default function Settings({ onClose, theme, accent, onThemeChange, onAccentChange, loaderId, onLoaderChange }) {
```

- [x] **Step 2: Add the tab button**

In `app/src/Settings.jsx`, change the tab list (line 70) from:

```jsx
          {['api-keys', 'ai', 'appearance'].map(tab => (
```

to:

```jsx
          {['api-keys', 'ai', 'appearance', 'loaders'].map(tab => (
```

and change the label expression (line 76) from:

```jsx
              {tab === 'api-keys' ? 'API Keys' : tab === 'ai' ? 'AI Settings' : 'Appearance'}
```

to:

```jsx
              {tab === 'api-keys' ? 'API Keys'
                : tab === 'ai' ? 'AI Settings'
                : tab === 'appearance' ? 'Appearance'
                : 'Loaders'}
```

- [x] **Step 3: Render the tab body**

In `app/src/Settings.jsx`, after the appearance block (lines 84-91, the `{activeTab === 'appearance' && ( ... )}` expression), add:

```jsx
          {activeTab === 'loaders' && (
            <LoadersTab loaderId={loaderId} onLoaderChange={onLoaderChange} />
          )}
```

- [x] **Step 4: Add imports and the LoadersTab component**

At the top of `app/src/Settings.jsx`, after `import './Settings.css';` (line 2), add:

```jsx
import OrganicLoader from './OrganicLoader';
import { LOADERS } from './loaderRegistry';
```

At the end of `app/src/Settings.jsx`, append:

```jsx
function LoadersTab({ loaderId, onLoaderChange }) {
  return (
    <div className="tab-section">
      <p className="loaders-hint">Pick the loading animation used across the app.</p>
      <div className="loader-grid">
        {LOADERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`loader-tile${loaderId === id ? ' loader-tile-active' : ''}`}
            onClick={() => onLoaderChange(id)}
            title={label}
          >
            <OrganicLoader name={id} size={64} title={label} />
            <span className="loader-tile-label">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
```

- [x] **Step 5: Style the picker grid**

Append to `app/src/Settings.css`:

```css
.loaders-hint {
  margin: 0 0 14px;
  color: var(--dim, #6f6f6a);
  font-size: 13px;
}
.loader-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 10px;
}
.loader-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 12px 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  color: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.loader-tile:hover { background: rgba(255, 255, 255, 0.06); }
.loader-tile-active {
  border-color: var(--accent, #39B549);
  background: rgba(57, 181, 73, 0.10);
}
.loader-tile-label {
  font-size: 11px;
  text-align: center;
  color: var(--dim, #6f6f6a);
}
```

- [x] **Step 6: Pass props from App.jsx to Settings**

In `app/src/App.jsx`, change the `<Settings ... />` block (lines 425-432) to add two props:

```jsx
      {showSettings && (
        <Settings
          onClose={() => setShowSettings(false)}
          theme={theme}
          accent={accent}
          onThemeChange={t => setTheme(t)}
          onAccentChange={a => setAccent(a)}
          loaderId={loaderId}
          onLoaderChange={handleLoaderChange}
        />
      )}
```

- [x] **Step 7: Verify build**

Run: `npm --prefix app run build`
Expected: exit 0.

- [x] **Step 8: Commit**

```bash
git add app/src/Settings.jsx app/src/Settings.css app/src/App.jsx
git commit -m "feat(app): add Loaders settings tab with 20-loader picker grid"
```

---

## Task 6: Wire the boot LoadingScreen

**Files:**
- Modify: `app/src/LoadingScreen.jsx:9` (props), `app/src/LoadingScreen.jsx:37-47` (render)

The accelerating spin + expand wrapper (`.loading-logo`) is preserved; the `<img>` inside is replaced by `<OrganicLoader>`, so the wrapper rotation/expansion composes with the loader's intrinsic motion.

- [x] **Step 1: Import and accept the prop**

In `app/src/LoadingScreen.jsx`, after line 2 (`import { getSpinDurationMs } from './loadingProgress';`), add:

```jsx
import OrganicLoader from './OrganicLoader';
```

Change the signature (line 9) from:

```jsx
export default function LoadingScreen({ brandName, onComplete }) {
```

to:

```jsx
export default function LoadingScreen({ brandName, onComplete, loaderId = 'l01' }) {
```

- [x] **Step 2: Replace the img with the loader**

In `app/src/LoadingScreen.jsx`, change the returned markup (lines 37-47) from:

```jsx
    <div className={`loading-overlay phase-${phase}`}>
      <img
        src="ourobores-icon.png"
        alt="Ourobores"
        className="loading-logo"
        style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }}
      />
      <div className="loading-brand">{brandName}</div>
    </div>
```

to:

```jsx
    <div className={`loading-overlay phase-${phase}`}>
      <div
        className="loading-logo"
        style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }}
      >
        <OrganicLoader name={loaderId} size={120} title="Loading Ourobores" />
      </div>
      <div className="loading-brand">{brandName}</div>
    </div>
```

- [x] **Step 3: Pass loaderId from App.jsx**

In `app/src/App.jsx`, change the `<LoadingScreen>` block (lines 220-223) from:

```jsx
        <LoadingScreen
          brandName="OUROBORES"
          onComplete={() => setLoadingDone(true)}
        />
```

to:

```jsx
        <LoadingScreen
          brandName="OUROBORES"
          onComplete={() => setLoadingDone(true)}
          loaderId={loaderId}
        />
```

- [x] **Step 4: Confirm the existing LoadingScreen test still passes**

Run: `npx jest app/src/loadingProgress.test.js --no-coverage`
Expected: PASS (the helper module is untouched; `getSpinDurationMs` is still imported and used on the wrapper).

- [x] **Step 5: Verify build**

Run: `npm --prefix app run build`
Expected: exit 0.

- [x] **Step 6: Commit**

```bash
git add app/src/LoadingScreen.jsx app/src/App.jsx
git commit -m "feat(app): render selected organic loader on the boot screen"
```

---

## Task 7: Wire the per-stage active indicator

**Files:**
- Modify: `app/src/App.jsx:290-304` (stage list render), `app/src/App.css` (append)

The active stage shows an organic loader in place of the static dot while a run is in progress; inactive/done stages keep the dot.

- [x] **Step 1: Replace the stage dot for the active stage**

In `app/src/App.jsx`, change the stage map body (lines 294-301) from:

```jsx
              <div
                key={stage.id}
                className={`stage${isActive ? ' stage-active' : ''}${isDone ? ' stage-done' : ''}`}
              >
                <span className="stage-dot" />
                {stage.label}
              </div>
```

to:

```jsx
              <div
                key={stage.id}
                className={`stage${isActive ? ' stage-active' : ''}${isDone ? ' stage-done' : ''}`}
              >
                {isActive && running
                  ? <OrganicLoader name={loaderId} size={16} className="stage-loader" title={`${stage.label} running`} />
                  : <span className="stage-dot" />}
                {stage.label}
              </div>
```

- [x] **Step 2: Style the stage loader slot**

Append to `app/src/App.css`:

```css
.stage-loader {
  flex: 0 0 auto;
  margin-right: 2px;
  color: var(--accent, #39B549);
}
```

- [x] **Step 3: Verify build**

Run: `npm --prefix app run build`
Expected: exit 0.

- [x] **Step 4: Commit**

```bash
git add app/src/App.jsx app/src/App.css
git commit -m "feat(app): show organic loader on the active pipeline stage"
```

---

## Task 8: Wire the general running indicator

**Files:**
- Modify: `app/src/App.jsx:400-412` (input bar region), `app/src/App.css` (append)

A small organic loader plus a "Running" label appears in the input bar while a run is active, giving a persistent busy signal next to the `You:` prompt.

- [x] **Step 1: Add the indicator to the input bar**

In `app/src/App.jsx`, change the running input-bar block (lines 400-412) from:

```jsx
        {running && (
          <div className="input-bar">
            <span className="input-prompt">You:</span>
            <input
              ref={inputRef}
              className="input-field"
              value={userInput}
              onChange={e => setUserInput(e.target.value)}
              onKeyDown={handleSendInput}
              placeholder="Type your message and press Enter..."
            />
          </div>
        )}
```

to:

```jsx
        {running && (
          <div className="input-bar">
            <span className="running-indicator">
              <OrganicLoader name={loaderId} size={18} className="running-loader" title="Run in progress" />
              <span className="running-label">Running</span>
            </span>
            <span className="input-prompt">You:</span>
            <input
              ref={inputRef}
              className="input-field"
              value={userInput}
              onChange={e => setUserInput(e.target.value)}
              onKeyDown={handleSendInput}
              placeholder="Type your message and press Enter..."
            />
          </div>
        )}
```

- [x] **Step 2: Style the indicator**

Append to `app/src/App.css`:

```css
.running-indicator {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 10px;
  color: var(--accent, #39B549);
}
.running-label {
  font-size: 12px;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--dim, #6f6f6a);
}
```

- [x] **Step 3: Verify build**

Run: `npm --prefix app run build`
Expected: exit 0.

- [x] **Step 4: Commit**

```bash
git add app/src/App.jsx app/src/App.css
git commit -m "feat(app): add organic running indicator to the input bar"
```

---

## Task 9: Full verification (run the app)

**Files:** none (verification only)

No jsdom means the components are proven by running the app, per the `verify` skill. Build/test runs are setup, not evidence.

- [x] **Step 1: Run the full unit suite (regression guard)**

Run: `npx jest --testPathIgnorePatterns "wire-proof" --no-coverage`
Expected: all suites pass, including the new `loaderRegistry.test.js` (313 + new tests, 0 failures).

- [x] **Step 2: Launch the app**

Run: `npm --prefix app start`
Expected: Electron window opens; the boot screen shows the selected organic loader animating (default `l01` Ouroboros Arc), accelerating, then expanding to reveal the OUROBORES brand.

- [x] **Step 3: Open Settings -> Loaders and confirm all 20 animate**

Click the gear icon -> Loaders tab. Expected: a grid of 20 tiles, each with a *moving* loader (this is the check that the broken-selector fix from Task 2 worked -- none should be frozen). Click several; the active tile gets the accent border.

- [x] **Step 4: Confirm live propagation**

With Settings still open, pick a distinctive loader (e.g. `l11` Ripple Rings). Close Settings, reload the app (Ctrl+R). Expected: the boot screen now uses the chosen loader (persisted via `localStorage`).

- [x] **Step 5: Drive a run and confirm the per-stage + running indicators**

Enter a project slug, click Run. Expected: the active pipeline stage shows the chosen loader (not a static dot), and the input bar shows the loader + "Running" label. Stop the run; the active-stage loader reverts to a dot and the running indicator disappears.

- [x] **Step 6: Capture evidence**

Screenshot the Loaders tab (all 20 animating) and a running state (per-stage + input-bar loader). Note any loader that fails to animate or renders clipped.

- [x] **Step 7: Final commit (if any fixes were needed)**

```bash
git add -A
git commit -m "fix(app): address organic loader rendering issues found in verification"
```

---

## Self-Review

**1. Spec coverage:**
- "All 20 ported" -> Task 1 (registry), Task 2 (CSS), Task 3 (component). Covered.
- "User-selectable via a setting" -> Task 4 (storage/state), Task 5 (picker tab). Covered.
- "Boot LoadingScreen" -> Task 6. Covered.
- "Per-stage active indicator" -> Task 7. Covered.
- "General running indicator" -> Task 8. Covered.
- Verification -> Task 9. Covered.

**2. Placeholder scan:** No TBD/TODO/"handle edge cases"/"similar to". Every code step shows full content. The only "verify visually" steps are Task 9, which is the legitimate runtime surface (no jsdom in repo).

**3. Type/name consistency:** `loaderId` (string id like `l01`) is consistent across `App.jsx`, `LoadingScreen` (`loaderId` prop), `Settings` (`loaderId`/`onLoaderChange`), `OrganicLoader` (`name` prop). `handleLoaderChange` defined in Task 4, used in Task 5. `OrganicLoader` props (`name`, `size`, `className`, `title`) match all call sites (sizes: 120 boot, 64 picker, 18 running, 16 stage). `normalizeLoaderId`/`LOADERS`/`DEFAULT_LOADER_ID` consistent between registry, storage, and component. CSS class `lNN` placement matches the JSX container in every case (the normalized convention).

**Known deviation from the prototype (intentional):** broken descendant selectors in the source (l02/l03/l06/l08/l13/l17/l19) are fixed by moving the `lNN` class to the outer container. Stray non-monochrome inline colors in the prototype (green on l05/l11) are dropped in favor of `currentColor`, honoring the design's stated "all black and white" intent while letting the app theme tint them.
