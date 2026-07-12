# Architecture Recovery -- Phase 0

Recovery effort to excise mock business data from the console renderer and route all
business state through App.jsx lifted state fed by real IPC channels.

## Stack Reality

The console app in `app/` is Vite + Electron + React, plain JavaScript.

- No Zustand (or any state library). State lives in App.jsx hooks and flows down via props.
- No TypeScript. No `tsc` gate exists.
- No eslint config. No lint gate exists.
- Tests: Jest run from the repo root against `app/src` (8 suites).
- Build: `npm run build` (vite build) inside `app/`.

## Spec Deviations

1. "Zustand store" in the spec maps to App.jsx lifted state plus `viewmodel/` pure
   functions. Creating a Zustand store is forbidden by the spec's Preservation Rule.
2. The DoD gate's `tsc` / `eslint` steps do not exist in this repo. The real gate is
   `npx jest app/src` (repo root) plus `npm run build` (in `app/`).
3. Phase 0 artifacts live in `docs/architecture-recovery/`, not loose in `docs/`.
4. The stage scrub/play control (WorkHeader prev/play/next + `manualIdx`) is a
   deliberate user-triggered inspection feature with a LIVE badge; it is KEPT.
5. MemoryModule vault-zone note counts have no live IPC source. The fake counts and
   timestamps are removed and replaced with static ACL reference data; adding a new
   IPC channel is deferred (out of scope).

## Health Gate (2026-07-11)

### git status --short

```
 M "AAL Dashboard.canvas"
 M "Excalidraw/02.1 Input Report Workflow Overview.md"
 M "Project Map.canvas"
?? docs/superpowers/plans/2026-07-02-faceless-mode-tracker-handshake.md
?? docs/superpowers/plans/2026-07-02-splice-emission-contract.md
?? docs/superpowers/plans/2026-07-11-architecture-recovery.md
```

`app/package-lock.json` present.

### npm install && npm run build (in app/)

```
> ourobores@0.1.0 build
> vite build

The CJS build of Vite's Node API is deprecated.
vite v5.4.21 building for production...
transforming...
./ourobores-icon.png referenced in ./ourobores-icon.png didn't resolve at build time, it will remain unchanged to be resolved at runtime
[check] 71 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   1.33 kB | gzip:  0.64 kB
dist/assets/index-aUxtM8KT.css   32.97 kB | gzip:  7.05 kB
dist/assets/index--YhZW96S.js   191.37 kB | gzip: 59.66 kB
[check] built in 818ms
```

Build: PASS.

### npx jest app/src (repo root)

```
PASS app/src/loadingProgress.test.js
PASS app/src/api/mockBackend.test.js

Test Suites: 8 passed, 8 total
Tests:       77 passed, 77 total
Snapshots:   0 total
Time:        1.696 s
Ran all test suites matching /app\src/i.
```

Tests: PASS (8 suites, 77 tests).

## Artifacts

- `dependency-graph.md` -- target data-flow graph (IPC -> App.jsx -> props)
- `ipc-map.md` -- full IPC surface with payload shapes
- `store-inventory.md` -- App.jsx state classified business vs UI
- `component-state-audit.md` -- components holding business state (one finding)
- `mock-data-inventory.md` -- remaining mock data and its disposition
- `migration-log.md` -- per-task log
