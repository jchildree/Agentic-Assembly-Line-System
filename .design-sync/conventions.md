# Ourobores UI Kit conventions

Terminal / cyberpunk aesthetic: near-black surfaces, neon cyan-green-blue accents, two display fonts. Components are self-styled via their own class names; you compose them and style your own layout glue with the CSS custom properties below.

## Setup and theming

No provider or wrapper component is required. Components render correctly as soon as `styles.css` is loaded. Theme and accent are switched with data attributes on any ancestor element (commonly `<html>` or a top-level container):

- `data-theme="light"` -- light surfaces. Default (unset) is the dark theme from `:root`.
- `data-accent="green" | "amber" | "red" | "blue"` -- recolors `--accent`, `--cyan`, `--green`, `--purple`. Unset uses the `:root` blue/cyan defaults.

Example: `<div data-theme="light" data-accent="green"> ... </div>`.

## Styling idiom: CSS custom properties

There is no utility-class framework. Style your own layout/glue elements with these tokens (defined in the stylesheet, re-themed by the data attributes above):

- Surfaces: `--bg` (page), `--surface` (panels), `--border` (hairlines)
- Text: `--text` (primary), `--muted` (secondary/labels)
- Accents: `--accent`, `--cyan`, `--green`, `--purple`
- Semantic: `--success`, `--danger`, `--warn`

Use them as `var(--surface)`, `var(--border)`, etc. Do not hardcode hex colors -- read the token so light/accent themes follow.

Fonts (loaded via the stylesheet from Google Fonts):

- `'Orbitron'` -- display, uppercase labels, button text. Use for headings and small letter-spaced labels.
- `'Share Tech Mono'` -- body text, monospace data, file names, dollar amounts.

## Where the truth lives

- Tokens + component CSS: `styles.css` -> `_ds_bundle.css` (every `var(--*)` and `.cost-*`/`.ft-*`/`.stage*`/`.btn*` class is defined there).
- Per-component API: each component's `.d.ts` (the `<Name>Props` interface) and `.prompt.md`.

Read those before composing -- they are the contract.

## Build snippet

```jsx
// Compose library components; use tokens for your own layout glue.
<div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
  <span style={{ fontFamily: 'Orbitron', textTransform: 'uppercase', letterSpacing: 2, color: 'var(--cyan)', fontSize: 12 }}>Pipeline</span>
  <StageItem label="Input AI" state="done" />
  <StageItem label="Build AI" state="active" />
  <StageItem label="QA AI" state="idle" />
  <Button variant="start">Run</Button>
</div>
```
