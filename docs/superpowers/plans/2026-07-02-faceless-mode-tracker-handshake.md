# Faceless / Caveman Mode-Tracker Handshake Fix

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the `caveman-mode-tracker.js` UserPromptSubmit hook recognize `faceless` activation phrases so that caveman-stats and the flag-based statusline work when the user invokes `/faceless` or "faceless mode" instead of `/caveman`.

**Architecture:** The tracker hook reads the raw user prompt and writes a flag file (`~/.claude/.caveman-active`) containing the active compression level. The `faceless` skill uses different trigger phrases than the tracker expects, so the flag is never written when the user activates via faceless vocabulary. Fix: extend the tracker's regex patterns and command parser to treat `/faceless` and "faceless mode" as equivalent to `/caveman` and "caveman mode".

**Tech Stack:** Node.js (no dependencies beyond Node stdlib). One file changed: `.claude/hooks/caveman-mode-tracker.js`. No new files.

**Encoding note:** The PostToolUse `check-encoding.js` hook blocks writes containing em-dashes, en-dashes, or smart quotes. Use `--` for em-dash, `-` for en-dash, straight quotes throughout. The existing file is ASCII-clean.

---

## Gap Analysis (pre-read, no test needed)

The tracker activates caveman mode on these patterns:

```
Natural language ON:
  /\b(activate|enable|turn on|start|talk like)\b.*\bcaveman\b/i
  /\bcaveman\b.*\b(mode|activate|enable|turn on|start)\b/i

Slash command ON:
  prompt.startsWith('/caveman')  ->  parses /caveman [arg]

Natural language OFF:
  /\b(stop|disable|deactivate|turn off)\b.*\bcaveman\b/i
  /\bcaveman\b.*\b(stop|disable|deactivate|turn off)\b/i
  /\bnormal mode\b/i
```

`faceless/SKILL.md` triggers: `"faceless mode"`, `"talk faceless"`, `"/faceless"`, `"be brief"`, `"less tokens"`, `"caveman mode"` (legacy), `"use caveman"` (legacy).

**Working (tracker fires):** "caveman mode" only.
**Broken (tracker silent):** "/faceless", "faceless mode", "talk faceless", "use caveman", "be brief", "less tokens".

---

## File Map

| File | Action |
|------|--------|
| `.claude/hooks/caveman-mode-tracker.js` | Modify -- extend regex patterns + add /faceless command handling |

---

## Task 1: Extend natural language activation patterns

The two activation regexes and the deactivation regexes need "faceless" added alongside "caveman".

**Files:**
- Modify: `.claude/hooks/caveman-mode-tracker.js`

- [ ] **Step 1: Read the file to get exact line content**

```bash
grep -n "caveman" .claude/hooks/caveman-mode-tracker.js
```

Locate the four lines containing the natural-language activation and deactivation regexes.

- [ ] **Step 2: Update the natural language ON patterns**

Find these two lines (approximate -- check exact content with grep):

```javascript
    if (/\b(activate|enable|turn on|start|talk like)\b.*\bcaveman\b/i.test(prompt) ||
        /\bcaveman\b.*\b(mode|activate|enable|turn on|start)\b/i.test(prompt)) {
```

Replace with:

```javascript
    if (/\b(activate|enable|turn on|start|talk like|use)\b.*\b(caveman|faceless)\b/i.test(prompt) ||
        /\b(caveman|faceless)\b.*\b(mode|activate|enable|turn on|start)\b/i.test(prompt)) {
```

Note: `use` is added to the first verb list (covers "use caveman", "use faceless").

- [ ] **Step 3: Update the natural language OFF patterns**

Find (approximate):

```javascript
    if (/\b(stop|disable|deactivate|turn off)\b.*\bcaveman\b/i.test(prompt) ||
        /\bcaveman\b.*\b(stop|disable|deactivate|turn off)\b/i.test(prompt) ||
        /\bnormal mode\b/i.test(prompt)) {
```

Replace with:

```javascript
    if (/\b(stop|disable|deactivate|turn off)\b.*\b(caveman|faceless)\b/i.test(prompt) ||
        /\b(caveman|faceless)\b.*\b(stop|disable|deactivate|turn off)\b/i.test(prompt) ||
        /\b(stop|disable|deactivate|turn off)\b.*\bfaceless\b/i.test(prompt) ||
        /\bnormal mode\b/i.test(prompt)) {
```

- [ ] **Step 4: Verify no encoding violations and no syntax errors**

```bash
node -e "require('./.claude/hooks/caveman-mode-tracker.js')" && echo "syntax OK"
```

Expected: `syntax OK`. If it throws, fix the syntax before continuing.

---

## Task 2: Add /faceless slash command handling

The tracker's command block only fires when `prompt.startsWith('/caveman')`. Add a parallel block for `/faceless`.

**Files:**
- Modify: `.claude/hooks/caveman-mode-tracker.js`

- [ ] **Step 1: Locate the /caveman command block**

```bash
grep -n "startsWith" .claude/hooks/caveman-mode-tracker.js
```

Find the block that starts with `if (prompt.startsWith('/caveman')) {` and ends with its closing `}`.

- [ ] **Step 2: Add a /faceless command block immediately after the /caveman block**

After the closing `}` of the `/caveman` block, insert:

```javascript
    // /faceless [lite|full|ultra|off] -- treated identically to /caveman [arg]
    if (prompt.startsWith('/faceless')) {
      const parts = prompt.split(/\s+/);
      const arg = parts[1] || '';
      let mode = null;

      if (!arg) {
        mode = getDefaultMode();
      } else if (arg === 'off' || arg === 'stop' || arg === 'disable') {
        mode = 'off';
      } else if (VALID_MODES.includes(arg) && !INDEPENDENT_MODES.has(arg)) {
        mode = arg;
      }

      if (mode && mode !== 'off') {
        safeWriteFlag(flagPath, mode);
      } else if (mode === 'off') {
        try { fs.unlinkSync(flagPath); } catch (e) {}
      }
    }
```

- [ ] **Step 3: Verify no syntax errors**

```bash
node -e "require('./.claude/hooks/caveman-mode-tracker.js')" && echo "syntax OK"
```

Expected: `syntax OK`.

---

## Task 3: Smoke-test the handshake manually

- [ ] **Step 1: Simulate a /faceless prompt through the hook**

```bash
echo '{"prompt":"/faceless full"}' | node .claude/hooks/caveman-mode-tracker.js
cat ~/.claude/.caveman-active
```

Expected: the flag file contains `full`.

- [ ] **Step 2: Simulate "faceless mode" natural language**

```bash
rm -f ~/.claude/.caveman-active
echo '{"prompt":"faceless mode"}' | node .claude/hooks/caveman-mode-tracker.js
cat ~/.claude/.caveman-active
```

Expected: flag file contains the default mode (typically `full`).

- [ ] **Step 3: Simulate deactivation**

```bash
echo '{"prompt":"stop faceless"}' | node .claude/hooks/caveman-mode-tracker.js
ls ~/.claude/.caveman-active 2>/dev/null && echo "FILE EXISTS (bad)" || echo "flag removed (good)"
```

Expected: `flag removed (good)`.

- [ ] **Step 4: Confirm "caveman mode" still works (regression check)**

```bash
echo '{"prompt":"caveman mode"}' | node .claude/hooks/caveman-mode-tracker.js
cat ~/.claude/.caveman-active
```

Expected: flag file contains the default mode. The legacy path must not regress.

---

## Task 4: Commit

- [ ] **Step 1: Stage and commit**

```bash
git add .claude/hooks/caveman-mode-tracker.js
git commit -m "fix(caveman-mode-tracker): recognize /faceless and 'faceless mode' as caveman activation

faceless/SKILL.md uses different trigger phrases than the tracker's regexes.
Only 'caveman mode' (legacy trigger) previously bridged both -- all faceless-
native phrases (/faceless, 'faceless mode', 'use caveman') were invisible to
the hook, so the stats flag was never written.

Changes:
- Natural language ON/OFF patterns now match 'faceless' alongside 'caveman'
- Added 'use' to the activation verb list (covers 'use caveman', 'use faceless')
- Added /faceless command block mirroring /caveman arg parsing

Closes #40"
```

- [ ] **Step 2: Push to a new branch and open PR**

```bash
git push -u origin fix/faceless-mode-tracker-handshake
gh pr create --title "fix(caveman-mode-tracker): recognize /faceless activation phrases" \
  --base main \
  --body "Fixes #40. Details in commit message."
```

---

## Self-review

**Spec coverage:**
- All faceless-native triggers verified against tracker patterns -- covered by gap analysis.
- `/faceless [arg]` maps to VALID_MODES correctly -- Task 2 uses `VALID_MODES.includes(arg)`.
- Legacy "caveman mode" trigger regression-checked -- Task 3 Step 4.
- Deactivation ("stop faceless") works -- Task 3 Step 3.

**Placeholder scan:** No TBD. Every code change shown in full. Every smoke test has a command + expected output.

**Type consistency:** `VALID_MODES`, `INDEPENDENT_MODES`, `getDefaultMode`, `safeWriteFlag`, `flagPath` all imported/defined in the existing file -- no new symbols introduced.

**Scope check:** One file changed. No new dependencies. No changes to the flag format, `caveman-config.js`, `caveman-stats.js`, or the faceless SKILL.md.
