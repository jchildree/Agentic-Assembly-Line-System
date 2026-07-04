# Ouroboros Console UI Rebuild -- Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> On execution start, copy this plan to `docs/superpowers/plans/2026-07-03-ouroboros-console.md` (writing-plans convention).

**Goal:** Replace the Electron app shell in `app/src/` with the Ouroboros Console design from `docs/design_handoff_ouroboros_console/` (high-fidelity HTML reference), static-first, then wire live run/cost/log data.

**Architecture:** New `app/src/console/` component tree (co-located .jsx/.css, plain CSS custom properties, no new deps) hosted by a slimmed `App.jsx` that keeps auth/loading gates, IPC wiring, and run lifecycle state. All derivable state math lives in a pure `app/src/viewmodel/console.js` with Jest tests (no JSX in tests -- babel config has no react preset).

**Tech Stack:** React 18 + Vite 5 + Electron 31, plain CSS, SVG SMIL animation, Jest (pure logic only).

---

## Context

The design handoff (`docs/design_handoff_ouroboros_console/`) contains a pixel-final HTML prototype (`Ouroboros Console.dc.html` -- markup, copy, and state logic in its bottom script block), a README spec (tokens, layout, animation rules, integration steps), and 3 pre-separated logo PNGs. Owner decisions made during planning:

1. **Full shell replacement.** New console (74px icon rail | 230px projects rail | work area with 62px header + 58px entry bar | 340px inspector on canvas) replaces the current App.jsx sidebar/log/toolbar. Existing features fold in: run-start form -> ProjectsRail "+" flow; log stream -> Inspector LIVE LOG + Chats module; FileTree data -> Files module; CostDashboard math -> Costs module; Settings modal stays (Config rail item opens it); Onboarding + LoadingScreen gates untouched.
2. **Static-first, then live.** Build pixel-perfect UI against reference data constants; final task swaps in live sources (run state from existing `[AAL] STATE` IPC parsing, costs from `window.aal.ledger.read()`, log tail from `run:output`). Scrubber/play stay as manual override.
3. **Pure-logic tests only.** State math in viewmodel functions with Jest tests, matching the existing `viewmodel/dashboard.js` pattern. Components verified visually.
4. **Wallet folds into Costs module.** WalletDashboard (ledger balance, Auth0 login, Stripe top-up, runs remaining) is not in the design module list; Costs module gets a wallet strip above the 3 stat cards (additive deviation) so nothing becomes unreachable.

## Key reference points

| What | Where |
|------|-------|
| Full design spec (tokens, layout, animation rules) | `docs/design_handoff_ouroboros_console/README.md` |
| Reference markup + all copy | `docs/design_handoff_ouroboros_console/Ouroboros Console.dc.html` lines 28-391 |
| Reference state logic + data shapes (AG, STAGES, EDGES, railDef, vaultZones, botCards, costLanes, otherMap, logTail, scrubber styling) | same file, script block lines 393-569 |
| Logo layers | `docs/design_handoff_ouroboros_console/assets/` (ouro-ring.png spins, ouro-center.png static, ourobores-icon-original.png reference) |
| Current shell to replace | `app/src/App.jsx` (473 lines), `app/src/App.css` |
| IPC state parsing that stays | `app/src/App.jsx:61-101` (`[AAL] STATE`, PAUSED, pause reason, waitingInput) |
| Existing viewmodel pattern to mirror | `app/src/viewmodel/dashboard.js` + `dashboard.test.js` |
| Cost math to reuse | `app/src/CostDashboard.jsx` (totalUsd / cacheSavingsUsd / per-lane) |
| Wallet math to reuse | `app/src/viewmodel/dashboard.js` `walletFromLedger()`, `app/src/WalletDashboard.jsx` |
| Data layer | `app/src/api/backendClient.js`, `liveBackend.js`; IPC surface `app/preload.js:5-54` |
| Asset serving | `app/vite.config.js` (`base:'./'`, `publicDir:'assets'`) -- reference as `./name.png`, never leading slash |
| Fonts | already in `app/index.html:8-10` (Orbitron 400/700/900 + Share Tech Mono, CSP allow-listed) -- no change needed |

## File structure (target)

```text
app/assets/
  ouro-ring.png, ouro-center.png, ourobores-icon-original.png   (copied from handoff)
app/src/console/
  tokens.css               --oc-* custom properties + shared keyframes
  consoleData.js           reference constants (AG, STAGES/LABELS/STATE_NAMES, EDGES,
                           NODE_POS, railDef, vaultZones, botCards, costLanes, otherMap,
                           defaultLogTail, module titles)
  OuroLogo.jsx / .css
  ConsoleShell.jsx / .css  layout frame + console UI state (module, manualIdx, selected,
                           playing, chatValue)
  IconRail.jsx / .css
  ProjectsRail.jsx / .css  absorbs run-start form + history + cost-cap footer
  WorkHeader.jsx / .css    state pill + prev/play/next
  EntryBar.jsx / .css      TALKING TO pill + input + gradient send
  CanvasModule.jsx / .css  SVG topology + NodeCard + VaultHub + Scrubber (internal)
  Inspector.jsx / .css     340px, canvas module only
  MemoryModule.jsx / .css
  BotsModule.jsx / .css
  CostsModule.jsx / .css   includes wallet strip (decision 4)
  ListModule.jsx / .css    generic rows for Chats + Files
app/src/viewmodel/
  console.js / console.test.js
```

Modified: `app/src/App.jsx`, `app/src/App.css` (stripped in final task), `app/src/main.jsx` (import tokens.css).
Untouched: Onboarding, LoadingScreen, Settings modal, OrganicLoader, loaderStorage, preload.js, main.js, index.html.
Unreferenced after cutover (files left in place): `LiveRuns.jsx`, `CostDashboard.jsx`, `WalletDashboard.jsx` (logic ported into console modules; deleting is a separate owner decision).

## Design tokens (tokens.css, exact values from README)

- Backgrounds: `--oc-bg:#05060A; --oc-bg-header:#070810; --oc-bg-rail:#080910; --oc-bg-card:#0A0C16; --oc-bg-input:#0B0D18; --oc-bg-active:#12141F;`
- Borders: `--oc-border:#15152A; --oc-border-card:#16182A; --oc-border-card2:#1A1C2E; --oc-border-ctl:#23263A;`
- Text: `--oc-text:#E8E8F0; --oc-text-2:#B9B9CC; --oc-muted:#8A8AB0; --oc-faint:#6B6B8A; --oc-label:#5A5A78;`
- Lanes: `--oc-input:#00D4FF; --oc-build:#39B549; --oc-qa:#9B6BE7; --oc-uat:#FFB300; --oc-owner:#1E9AFF; --oc-orch:#8A8AB0; --oc-error:#FF6060;`
- Gradient: `--oc-brand-grad:linear-gradient(135deg,#39B549,#00D4FF);` (wordmark variant `...#00D4FF 55%,#1E9AFF`)
- Keyframes (defined once here): `oc-spin` (to rotate 360deg), `oc-blink` (opacity 1 to .25), `oc-halopulse` (translate(-50%,-50%) scale 1 to 1.07, opacity .5 to .85), `oc-vaultpulse` (opacity .25 to .6), `oc-dashflow` (stroke-dashoffset to -28)
- Radii: 7-9px controls/rows, 11-12px cards, 14px graph nodes. Base font 13px Share Tech Mono; Orbitron 900 wordmark / 700 headings

IMPORTANT: use only `--oc-*` names -- existing `[data-accent]` rules remap `--green`/`--cyan` and must not corrupt lane colors. Console is dark-only.

## Viewmodel contract (app/src/viewmodel/console.js -- pure ESM, no React)

```js
export const STAGES = ['input','build','qa','uat','owner','complete'];
export const LABELS = ['Input','Build','QA','UAT','Owner','Done'];
export const STATE_NAMES = ['INPUT_RUNNING','BUILD_RUNNING','QA_RUNNING','UAT_RUNNING','OWNER_UAT','PHASE_COMPLETE'];
export const LANE_COLORS = { input:'#00D4FF', build:'#39B549', qa:'#9B6BE7', uat:'#FFB300', owner:'#1E9AFF', orchestrator:'#8A8AB0', complete:'#39B549' };

export function stageIndexFromState(stateName) {}      // 0..5, -1 unknown
export function effectiveIdx(liveState, manualIdx) {}   // manualIdx ?? stageIndexFromState ?? 0
export function stateColor(idx) {}                      // lane color; '#39B549' at idx>=5
export function nodeFlags(idx) {}                       // {orchestrator:{active,done:false}, input:{active,done}, ...} via order map {orchestrator:-1,input:0,build:1,qa:2,uat:3,owner:4}
export function scrubStops(idx) {}                      // 6x {label,dot,ring,glow,txt,index} -- port exact styling ternaries from reference script lines 468-479
export function inspectorSelection(selected, idx) {}    // selected || (idx>=5 ? 'vault' : STAGES[idx])
export function railItems(module, railDef) {}           // active flag + tint (inactive '#7E7E9E')
export function capPct(totalUsd, capUsd) {}             // '0%'..'100%' clamped; cap<=0 -> '0%'
export function laneBars(laneTotals) {}                 // {usd:'0.0000', bar:'NN%'} normalized to max lane, 2% floor
export function costStats(ledgerEntries) {}             // {totalUsd, cacheSavedUsd, laneTotals} -- port CostDashboard.jsx math
export function logTailFromLogs(logs, n = 5) {}         // last n -> {text,color}: [AAL] green #39B549, [acl] #4FB87A, [cost] #6B6B8A, stderr #FF6060, else #8A8AB0
export function fileRowsFromTree(entries) {}            // dir #FFB300, .md envelope #00D4FF, file #39B549
export function playNextIdx(idx) {}                     // (idx+1)%6
export function playPrevIdx(idx) {}                     // (idx+5)%6
```

console.test.js: per function -- happy path, boundaries (idx 0 and 5), unknown state name, empty ledger, cap 0, manual-override precedence over live state, log color mapping, laneBars normalization + floor. Mirror `dashboard.test.js` style; root Jest babel-CJS transform already covers `app/src/**/*.js`.

## App.jsx restructure

STAYS: auth gate + Onboarding; LoadingScreen gate + loaderId; IPC effects (onOutput parsing at lines 61-101, onDone, fileTree start/onEvent/onReady + cleanup); run lifecycle state + handlers (projectSlug, capUsd, resumeId, workDir, autoAccept, running, logs, activeStage, exitCode, pausedRunId/pauseReason, projectHistory, handleStart/Stop/Resume/SendInput/Browse); theme/accent effects; showSettings + `<Settings>` render.

REPLACED: entire old JSX body -> `<ConsoleShell {...props} />`. Props: `{ activeStage, running, logs, projectSlug, capUsd, workDir, resumeId, autoAccept, projectHistory, treeEntries, treeReady, pausedRunId, pauseReason, exitCode, waitingInput, onStart, onStop, onResume, onSendInput, onOpenSettings, onPickFolder, setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept }`. Console-only UI state (module, manualIdx, selected, playing + 2400ms interval, chatValue) lives inside ConsoleShell.

---

## Tasks (one commit each; app runnable at every step)

### Task 1: Assets + tokens + OuroLogo

**Files:** Create `app/assets/ouro-ring.png`, `app/assets/ouro-center.png`, `app/assets/ourobores-icon-original.png` (copy from `docs/design_handoff_ouroboros_console/assets/`); `app/src/console/tokens.css`; `app/src/console/OuroLogo.jsx` + `.css`. Modify `app/src/main.jsx` (add `import './console/tokens.css'`).

- [ ] Copy 3 PNGs into `app/assets/`
- [ ] Write tokens.css (all `--oc-*` vars + 5 keyframes above)
- [ ] Write OuroLogo:

```jsx
// app/src/console/OuroLogo.jsx
import './OuroLogo.css';

export default function OuroLogo({ size = 44 }) {
  return (
    <div className="ouro-logo" style={{ width: size, height: size }}>
      <img className="ouro-logo-ring" src="./ouro-ring.png" alt="" />
      <img className="ouro-logo-center" src="./ouro-center.png" alt="Ouroboros" />
    </div>
  );
}
```

```css
/* app/src/console/OuroLogo.css */
.ouro-logo { position: relative; filter: drop-shadow(0 0 7px rgba(57,181,73,.45)); }
.ouro-logo img { position: absolute; inset: 0; width: 100%; height: 100%; }
.ouro-logo-ring { animation: oc-spin 9s linear infinite; }
```

- [ ] Visual check: temporarily render `<OuroLogo/>` in App sidebar, `npm run dev` in app/, confirm snakes spin and wordmark stays still. Remove temp render
- [ ] Commit: `feat(app): ouro logo assets + console design tokens`

### Task 2: Viewmodel + tests (TDD)

**Files:** Create `app/src/viewmodel/console.js`, `app/src/viewmodel/console.test.js`.

- [ ] Write console.test.js first (all cases in contract above); run `npx jest app/src/viewmodel/console.test.js` from repo root -- expect FAIL (module missing)
- [ ] Implement console.js; run again -- expect PASS
- [ ] Full suite `npm test` green
- [ ] Commit: `feat(app): console viewmodel (pure state math) + tests`

### Task 3: Shell cutover

**Files:** Create `consoleData.js`, `ConsoleShell.jsx/.css`, `IconRail.jsx/.css`, `ProjectsRail.jsx/.css`, `WorkHeader.jsx/.css`, `EntryBar.jsx/.css` (all under `app/src/console/`). Modify `app/src/App.jsx`.

- [ ] consoleData.js: transcribe AG object (7 agents incl. vault: name/kicker/provider/color/status/role/write/read -- copy verbatim from reference script lines 411-433), railDef (6 items with glyphs, lines 458-465), module titles map (line 481), EDGES array (6 arc paths, lines 438-445), NODE_POS `{orchestrator:[360,110], input:[542,215], build:[542,425], qa:[360,530], uat:[178,425], owner:[178,215], vault:[360,320]}`, vaultZones/botCards/costLanes/otherMap/defaultLogTail (lines 484-531)
- [ ] ConsoleShell: flex row layout per reference line 28 (bg #05060A, 13px Share Tech Mono); owns useState for module/manualIdx/selected/playing/chatValue + play interval (2400ms, cleared on pause/unmount); renders IconRail | ProjectsRail | work column (WorkHeader / module body / EntryBar) | Inspector slot (canvas only, placeholder div until Task 5)
- [ ] IconRail per reference lines 31-51: OuroLogo top, 6 module items (58px wide, glyph 17px + 8px uppercase label, active = #12141F bg + #262640 border + 3px green glow bar at left -8px), Config pinned bottom -> onOpenSettings
- [ ] ProjectsRail per lines 54-101: gradient wordmark header + "Agentic Assembly Line / v1.1" subline; PROJECTS label + "+" toggling inline new-run form (slug, cap, workDir + Browse, resumeId, autoAccept, Run/Stop buttons -- reuse existing handlers via props); active card = current run (green left bar, blinking dot via oc-blink, phase sub-line); projectHistory as inactive cards (DONE green / ABORTED red); footer run-id row + cost-cap bar (gradient fill width from capPct -- static '4%' until Task 8)
- [ ] WorkHeader per lines 106-121: module title/sub, state pill (blinking dot + STATE_NAMES[idx] in stateColor), prev/play/next controls (play button green-bordered #2A6B33/#0E1A12, glyph swaps play/pause)
- [ ] EntryBar per lines 339-344: "TALKING TO" label, agent pill colored by inspectorSelection, input (Enter -> onSendInput + clear), 34px gradient send button
- [ ] App.jsx: replace body with `<ConsoleShell .../>` per restructure section; TEMPORARY module bodies -- canvas slot renders existing raw log stream (keeps app usable), others render hint text
- [ ] `npm run dev`: auth + loading gates work, shell matches reference frame, run can start/stop, logs visible
- [ ] Commit: `feat(app): replace shell with ouroboros console frame`

### Task 4: CanvasModule (hero)

**Files:** Create `app/src/console/CanvasModule.jsx` + `.css`. Modify `ConsoleShell.jsx` (mount it).

- [ ] Stage: absolute inset, `radial-gradient(circle at 50% 45%, #0A0C16 0%, #06070E 70%)`, corner watermark "ASSEMBLY LINE / LIVE TOPOLOGY"
- [ ] TopologySvg (720x640, overflow visible): 3 solid spokes + 3 dashed spokes + 6 base arcs (transcribe path d attrs verbatim from reference lines 133-145); active edge `d={EDGES[idx]}` stroke stateColor(idx), stroke-dasharray 7 11, oc-dashflow animation, drop-shadow filter; 3 `<circle>` dots with `<animateMotion dur="2s" begin="0s|0.7s|1.3s" repeatCount="indefinite"><mpath href="#oc-active-edge"/></animateMotion>` (r 4 lane color / r 3 white .9 / r 3.5 lane .7). **`key={idx}` on the `<svg>`** -- Chromium does not re-resolve mpath after d changes (Risk 1)
- [ ] NodeCard (internal component): absolutely positioned from NODE_POS, 140px wide, #0C0D18 bg, per-node border tints from reference (input #14384A, build #1B3A22, qa #2A1E45, uat #3A2E10, owner #143050, orch #3A3A55), swatch + kicker, Orbitron 700 12px name, provider line; halo div when nodeFlags active (164x78 orch / 164x82 others, lane border + 30px glow, oc-halopulse 1.8s); check badge when done (18px circle, top -7 / right -7, lane bg, dark check glyph)
- [ ] VaultHub at center: 186px pulsing ring (oc-vaultpulse 3s), gradient-border card -- exactly `border:1.5px solid transparent; background:linear-gradient(#0A0E16,#0A0E16) padding-box, var(--oc-brand-grad) border-box;` (Risk 2: no later background-color override), LLM WIKI kicker, Orbitron VAULT title, zone chips input/build/qa-lock
- [ ] Clicks: node/hub -> setSelected(id); Scrubber bottom-center from scrubStops(idx), dot click -> setManualIdx(i), 16px connector lines between stops
- [ ] Visual check vs reference: step prev/next cycles edge + halo + scrubber; play cycles every 2.4s
- [ ] Commit: `feat(app): canvas topology module with animated active edge`

### Task 5: Inspector

**Files:** Create `app/src/console/Inspector.jsx` + `.css`. Modify `ConsoleShell.jsx` (replace placeholder).

- [ ] Per reference lines 349-388: header (kicker in agent color, Orbitron 700 18px name, provider pill, status dot); scroll body: ROLE paragraph, WRITE SCOPE (green-tinted code block #0A0F0C / #16241A / #8AB89A), READ SCOPE (neutral block), LIVE LOG (defaultLogTail static, 10px mono lines with per-line colors), HANDOVER ENVELOPE card (filename + schema-check green chip + yaml-check cyan chip)
- [ ] Data: `AG[inspectorSelection(selected, idx)]`; renders only when module === 'canvas'
- [ ] Commit: `feat(app): agent inspector panel`

### Task 6: Memory + Bots + Costs modules

**Files:** Create `MemoryModule.jsx/.css`, `BotsModule.jsx/.css`, `CostsModule.jsx/.css` under `app/src/console/`. Modify `ConsoleShell.jsx`.

- [ ] MemoryModule per lines 254-275: hint label, 2-col grid of vaultZones cards (path in zone color, note count, write:/read: chips, latest line), red ACL audit banner (#2A1420 border / #120A10 bg, warning line + copy)
- [ ] BotsModule per lines 280-298: hint, 3-col grid of botCards (lane kicker, status pill, Orbitron 16px name, model line, divider, in/MTok + out/MTok + run cost rows)
- [ ] CostsModule per lines 303-319 + wallet strip (decision 4): wallet row above stat cards -- balance + runs remaining from `walletFromLedger()` (reuse `app/src/viewmodel/dashboard.js:47`) + Top-Up button reusing the WalletDashboard top-up flow, styled as console card; then 3 stat cards (RUN TOTAL green / CAP white / CACHE SAVED cyan, Orbitron 22px) + SPEND BY LANE bars from laneBars (static costLanes input)
- [ ] Commit: `feat(app): memory, bots, costs modules (wallet folded into costs)`

### Task 7: List modules + Config

**Files:** Create `ListModule.jsx/.css`. Modify `ConsoleShell.jsx`.

- [ ] ListModule generic rows per lines 324-334 (color dot, label, right-aligned meta); Chats = otherMap.chats reference rows + live log tail rows when logs exist; Files = `fileRowsFromTree(treeEntries)` when treeReady, else otherMap.files reference rows
- [ ] Remove Task 3 temporary canvas log stream (Chats now covers it)
- [ ] Verify Config rail item opens Settings modal (wired in Task 3)
- [ ] Commit: `feat(app): chats/files modules via generic list`

### Task 8: Live wiring

**Files:** Modify `ConsoleShell.jsx`, `WorkHeader.jsx`, `ProjectsRail.jsx`, `CostsModule.jsx`, `Inspector.jsx`.

- [ ] `effectiveIdx(activeStage, manualIdx)` drives pill/edge/halos/scrubber; scrub/step/play set manualIdx; add LIVE affordance in WorkHeader that resets manualIdx to null (shown only when manualIdx !== null and a run is active)
- [ ] Costs: `window.aal.ledger.read()` on mount + when `running` flips false -> `costStats()`; RUN TOTAL / CACHE SAVED / lane bars live; CAP card + rail footer bar from capUsd prop via capPct
- [ ] Inspector LIVE LOG = `logTailFromLogs(logs, 5)`; run-id in section label from live run when known
- [ ] ProjectsRail: active card sub-line from LABELS[effectiveIdx]; DONE/ABORTED from exitCode; paused run shows Resume action
- [ ] `npm test` green; manual end-to-end (start stub run, watch state pill + edge + scrubber advance, costs populate on finish)
- [ ] Commit: `feat(app): wire console to live run state, ledger, log tail`

### Task 9: Cleanup + pixel pass

**Files:** Modify `app/src/App.css`.

- [ ] Strip dead old-shell selectors from App.css (keep: reset, :root tokens + theme/accent attrs used by Settings modal, anything LoadingScreen/Onboarding reference via global classes). Grep each removed class for usage first
- [ ] Confirm App.jsx no longer imports WalletDashboard/CostDashboard/LiveRuns
- [ ] Side-by-side pixel check vs `Ouroboros Console.dc.html` open in browser at 1440x900: tokens, spacing, animations (spin 9s, blink, halo 1.8s, dashflow .9s, dots 2s staggered)
- [ ] Full `npm test` green
- [ ] Commit: `chore(app): remove legacy shell styles, pixel polish`

---

## Risks

1. **SMIL mpath + dynamic d** -- dots keep flying the old arc after edge change. Fix: `key={idx}` on svg (Task 4).
2. **Gradient border** -- exact two-layer background shorthand required; a later background-color declaration kills it.
3. **file:// assets** -- relative `./name.png` in JSX src only (matches existing `./ourobores-icon.png` pattern); never leading slash; avoid CSS url() for these (bundled CSS urls resolve relative to the CSS file).
4. **Accent remap** -- `[data-accent]` rewrites `--green`/`--cyan`; console uses `--oc-*` only. Light theme will not restyle console (dark-only, accepted).
5. **Jest** -- console.test.js must stay JSX-free (no react preset in babel config).
6. SMIL pauses when window occluded in some Chromium configs -- cosmetic only.

## Verification (end-to-end)

1. `npm test` from repo root -- all suites green including new console.test.js.
2. `cd app && npm run dev` -- Electron opens: Onboarding/Loading gates intact, console shell renders, logo ring spins over static wordmark.
3. Module walk: click each rail item (Canvas/Memory/Bots/Chats/Files/Costs); Config opens Settings modal.
4. Canvas: prev/next/play cycle all 6 stages; active edge + dots + halo + scrubber + state pill stay in sync; node click updates Inspector.
5. Live run (stub adapter): start run from ProjectsRail form; state pill follows `[AAL] STATE` lines; Inspector LIVE LOG tails output; on finish, Costs + rail cap bar populate from ledger; DONE state on project card.
6. Pixel: compare against reference HTML in browser at 1440x900.
