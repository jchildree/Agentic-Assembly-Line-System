# Handoff: Ouroboros Console (AAL Dashboard Redesign)

## Overview
A redesigned operator console for the Agentic Assembly-Line System ("OUROBORES"): a live run-topology view of the six-stage pipeline (Input → Build → QA → UAT → Owner → Done) around the shared Obsidian Vault, plus Memory/Bots/Chats/Files/Costs modules, an agent inspector, and an animated brand mark where the three snakes spin while the wordmark stays still.

## About the Design Files
The files in this bundle are **design references created in HTML** (`Ouroboros Console.dc.html` + `support.js` runtime). They are prototypes showing intended look and behavior — **not production code to copy directly**. The task is to recreate this design in the existing app environment: **React 18 + Vite + Electron** (`app/src/`), following the patterns already used there (component + co-located CSS file, e.g. `LiveRuns.jsx` / `LiveRuns.css`, viewmodel in `app/src/viewmodel/`, data via `app/src/api/backendClient.js`).

Open `Ouroboros Console.dc.html` in a browser to see the working reference.

## Fidelity
**High-fidelity.** Colors, typography, spacing, and interactions are final. Recreate pixel-perfectly.

## Assets (ship these)
Copy `assets/` into `app/assets/` (or `app/src/assets/` per your Vite setup):
- `ouro-ring.png` — the three snakes ONLY; center emblem blacked out. **This layer rotates.**
- `ouro-center.png` — the "OUROBORES" wordmark + reticle ONLY, transparent elsewhere. **This layer is static.**
- `ourobores-icon-original.png` — original full logo, for reference / other uses.

### Animated logo component (key design update)
Two absolutely-stacked `<img>` layers, same box:

```jsx
// OuroLogo.jsx
export function OuroLogo({ size = 44 }) {
  return (
    <div style={{ width: size, height: size, position: 'relative',
                  filter: 'drop-shadow(0 0 7px rgba(57,181,73,.45))' }}>
      <img src={ring}   style={{ position:'absolute', inset:0, width:'100%', height:'100%',
                                 animation:'ouro-spin 9s linear infinite' }} alt=""/>
      <img src={center} style={{ position:'absolute', inset:0, width:'100%', height:'100%' }} alt="Ouroboros"/>
    </div>
  );
}
```
```css
@keyframes ouro-spin { to { transform: rotate(360deg); } }
```
Rules: snakes spin 360° in **9s, linear, infinite**; the wordmark/reticle layer never rotates. Do not re-cut the layers from the original PNG — use the provided pre-separated PNGs.

## Design Tokens
Fonts: **Orbitron** (900 wordmark, 700 headings/names) + **Share Tech Mono** (all body/UI), via Google Fonts.

Colors:
- Background scale: `#05060A` (app bg), `#070810` (header/entry bar), `#080910` (rails), `#0A0C16` (cards), `#0B0D18` (inputs/pills), `#12141F` (active rail item / track)
- Borders: `#15152A` (panel dividers), `#16182A` / `#1A1C2E` (cards), `#23263A` (controls)
- Text: `#E8E8F0` (primary), `#B9B9CC` (secondary), `#8A8AB0` (muted), `#6B6B8A` (faint), `#5A5A78` (section labels)
- Lane accents: Input `#00D4FF` · Build `#39B549` · QA `#9B6BE7` · UAT `#FFB300` · Owner `#1E9AFF` · Orchestrator `#8A8AB0` · Error `#FF6060`
- Brand gradient: `linear-gradient(135deg, #39B549, #00D4FF)` (also `→ #1E9AFF` on wordmark text)

Radii: 7–9px controls/rows, 11–12px cards, 14px graph nodes. Base font 13px; section labels 8–9.5px with 1–2px letter-spacing, uppercase.

## Layout (1440×900 reference, all panels fixed except work area)
1. **Icon rail** — 74px. Top: OuroLogo (44px, spinning). Then module items (58px wide, glyph 17px + 8px uppercase label): Canvas, Memory, Bots, Chats, Files, Costs; Config pinned bottom. Active item: `#12141F` bg, `#262640` border, 3px lane-green glow bar on left.
2. **Projects rail** — 230px. Wordmark "OUROBORES" (Orbitron 900, 15px, 3px tracking, brand-gradient text) + "Agentic Assembly Line · v1.1". Project list cards (active: `#10131F` bg, `#2A3350` border, green left bar + blinking dot; states DONE `#39B549` / ABORTED `#FF6060`). Footer: run id + cost-cap progress bar (gradient fill, `$total / $cap`).
3. **Work area** — flexible. 62px header (module title/sub, state pill with blinking dot + state name e.g. `BUILD_RUNNING`, prev/play/next run controls) · module body · 58px entry bar ("TALKING TO" + agent pill + message input + gradient send button).
4. **Inspector** — 340px, canvas module only. Selected agent: kicker, name (Orbitron 700 18px), provider pill, status; ROLE paragraph; WRITE SCOPE (green-tinted code block) and READ SCOPE (neutral code block); LIVE LOG tail (5 monospace lines, color-coded); HANDOVER ENVELOPE card with `schema ✓` / `yaml ✓` chips.

### Canvas module (hero)
Radial-gradient stage (`#0A0C16 → #06070E`). Hexagonal ring topology, 720×640: VAULT hub at center (gradient-border card, pulsing halo ring, zone chips `input`/`build`/`qa🔒`), six nodes on a 210px-radius circle at the hexagon points (Orchestrator top, then clockwise Input, Build, QA, UAT, Owner). Node card: 140px, `#0C0D18` bg, lane-color border tint, swatch + kicker, Orbitron name, provider line.
- **Active node**: pulsing halo (lane-color border + 30px glow, `scale 1↔1.07`, 1.8s ease-in-out).
- **Completed node**: lane-color check badge, top-right.
- **Active edge**: arc between current stage nodes, lane color, dashed `7 11` with flowing dash animation (0.9s) + 3 dots traveling along the path (2s loop, staggered) — SVG `animateMotion` in the reference; use SVG or Framer Motion equivalent.
- **Scrubber** (bottom center): 6 dots + labels (Input…Done); click jumps to state; play cycles states every 2.4s.

### Other modules
- **Memory**: 2-col grid of vault-zone cards (path in zone color, note count, `write:`/`read:` chips, latest file) + red ACL-audit banner card.
- **Bots**: 3 provider lane cards (lane kicker, status pill, Orbitron provider name, model line, in/out per-MTok rates, run cost).
- **Costs**: 3 stat cards (RUN TOTAL green / CAP white / CACHE SAVED cyan, Orbitron 22px) + spend-by-lane bars.
- **Chats / Files / Settings**: simple row lists (color dot, label, right-aligned meta).

## Interactions & State
State: `module` ('canvas'|'memories'|'bots'|'chats'|'files'|'costs'|'settings'), `stateIdx` (0–5 pipeline stage), `selected` (agent id or null), `playing` (bool), chat input value.
- Rail click → switch module (clears selection). Node/hub click → select agent in inspector. Default inspector selection = currently active stage's agent (vault when complete).
- Prev/next step `stateIdx ±1 mod 6`; play = interval 2400ms advancing stateIdx; pause clears it.
- Header state pill and active edge/halo/scrubber all derive from `stateIdx`.
- Blink animation (dots): opacity 1↔0.25, ~1.3–1.4s.
- Wire real data where available: run state from `orchestrator/states.js` state machine names (`INPUT_RUNNING`, `BUILD_RUNNING`, `QA_RUNNING`, `UAT_RUNNING`, `OWNER_UAT`, `PHASE_COMPLETE`), costs from cost-tracker/ledger endpoints, log tail from run logs, vault zones from `hooks/vault-acl.js` config. The reference's data objects (see `AG`, `vaultZones`, `botCards`, `costLanes` in the HTML's script block) show the exact shapes rendered.

## Files
- `Ouroboros Console.dc.html` — full reference design (markup + all copy + the state logic in the bottom `<script>` block)
- `support.js` — runtime required to open the HTML reference locally (not for production)
- `assets/` — logo layers (see above)

## Suggested integration steps
1. Add assets + `OuroLogo` component with the two-layer spin; replace the current app logo usage.
2. Build the shell (icon rail, projects rail, header, entry bar) as static layout with tokens above.
3. Implement Canvas topology (SVG ring + positioned node cards + scrubber) driven by the orchestrator state machine.
4. Inspector panel bound to node selection.
5. Memory / Bots / Costs / list modules.
6. Hook to live backend (`backendClient` / `liveBackend`), replacing reference data.
