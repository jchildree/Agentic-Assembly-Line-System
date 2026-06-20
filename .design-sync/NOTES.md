# design-sync notes (ourobores-ui)

Repo-specific gotchas for future syncs of the Ourobores UI kit.

## Source shape

- This repo is an Electron app (`app/`), NOT a published design-system package. The synced DS is an EXTRACTION: `ds-kit/` holds decoupled, prop-only copies of the app's presentational components plus primitives authored from `app/src/App.css`'s class vocabulary.
- Source of truth for the look is `app/src/App.css` (tokens + primitive classes) and `app/src/*.css` (component styles). `ds-kit/styles/tokens.css` and `ds-kit/styles/components.css` are hand-lifted copies. If the app's CSS changes, re-lift them.
- Decoupling done in `ds-kit/components/*`: removed `window.aal.*` IPC and lifted data to props (CostDashboard `entries`, Onboarding/auth excluded), removed the `loadingProgress` import (inlined `getSpinDurationMs`), and made LoadingScreen take a `logoSrc` prop instead of the hardcoded 1.6MB `ourobores-icon.png` (kept the icon out of the bundle).

## Build

- `--node-modules app/node_modules` (react resolves there).
- `@types/react@18` installed `--no-save` at the REPO ROOT (`node_modules/@types/react`). ts-morph walks up from `ds-kit/` for React utility types; it does NOT look in `app/node_modules`. Without it, Button/Input emit empty prop bodies (`[DTS_REACT]`). A fresh clone must reinstall it before rebuilding.
- `dtsPropsFor` in config restores design-relevant HTML props (disabled/onClick/placeholder/etc) the converter's HTMLAttributes filter drops from Button and Input.
- Windows: `package-build.mjs` occasionally hits `EPERM` removing `ds-bundle/` (file lock). Re-run after `rm -rf ds-bundle`.

## Fonts

- Orbitron + Share Tech Mono load via a Google Fonts `@import` at the top of `ds-kit/styles/tokens.css`, hoisted by esbuild to the top of `_ds_bundle.css`. Validate reports `[FONT_REMOTE]` (expected, non-blocking) -- fonts are served at runtime from the CDN, not shipped in `fonts/`.

## Known render warns

- `[FONT_REMOTE]` "Share Tech Mono", "Orbitron" -- expected (CDN @import). Not a new warn.
- `[RENDER_SKIPPED]` -- render check intentionally skipped (user declined the ~200MB chromium install). Previews were NOT machine-verified.

## Re-sync risks

- All 7 components ship as FLOOR CARDS (no authored previews in `.design-sync/previews/`). They are the deliberate baseline; author `.design-sync/previews/<Name>.tsx` on any later sync to upgrade them.
- Renders were never machine-checked (no chromium). A re-sync that enables the render check may surface layout issues, especially LoadingScreen (a fixed/absolute full-bleed overlay) and the conic-gradient fallback logo.
- Token/style drift: `ds-kit/styles/*.css` are manual copies of `app/src/*.css`. They will silently go stale if the app restyles. No generator keeps them in sync.
- `dtsPropsFor` bodies for Button/Input are hand-maintained; if those components gain real props, update the config bodies.
