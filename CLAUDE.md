# Agentic Assembly Line -- Project Instructions

Project-specific guidance for Claude Code. Global rules live in `~/.claude/CLAUDE.md`.
Domain terms and avoid-lists are in `CONTEXT.md`. Wiki index is injected at session start.

## Active Hooks

Two layers apply: this project's `.claude/settings.json` and global `~/.claude/settings.json`. The only hook that BLOCKS a write is the global PreToolUse encoding guard.

### Project hooks (`.claude/settings.json`)

| Event | Matcher | Hook | Effect | Blocks? |
|-------|---------|------|--------|---------|
| SessionStart | startup | `caveman-activate.js` | Turns on caveman compression mode | No |
| SessionStart | startup | `captain-caveman.js` | Captain Caveman persona / state init | No |
| SessionStart | startup | `wiki-memory-inject.js` | Injects the wiki index (8KB cap) | No |
| SessionStart | startup | `skill-metadata-loader.js` | Loads the skills registry | No |
| UserPromptSubmit | (all) | `caveman-mode-tracker.js` | Re-injects the caveman-mode reminder | No |
| PostToolUse | `Write\|Edit` | `check-encoding.js` | Flags em-dash / smart quotes / non-ASCII AFTER the write | No (post-write, advisory) |

### Global hooks (`~/.claude/settings.json`, apply to every project)

| Event | Matcher | Hook | Effect | Blocks? |
|-------|---------|------|--------|---------|
| PreToolUse | `Write\|Edit` | `pre-write-style.ps1` | Injects the "Pre-Write Style Rules" seen before each edit | No (advisory) |
| PreToolUse | `Write\|Edit` | inline python guard | `exit 2` if `content` / `new_string` contains em-dash, en-dash, or smart quotes | YES -- rejects the write before it lands |

Encoding workaround (the real blocker): write ASCII only -- `--` for em-dash, `-` for en-dash, straight `'` `"`. The global python guard denies the write up front, so the edit never applies until the content is clean. If a clean-ASCII edit still fails, the hook itself is buggy (a past syntax error blocked valid ADR edits); inspect the python one-liner in `~/.claude/settings.json` and `~/.claude/hooks/pre-write-style.ps1` instead of looping retries.

## Skill Audit Pipeline

Local-first, manual-run pipeline in `.audit/` that audits skills in rate-limit-safe chunks. No unattended API spend; no auto-applied fixes. Full docs: `.audit/README.md`.

| Command | Effect |
|---------|--------|
| `node .audit/run.js --dry-run --limit 5` | Preview the selected chunk + the `/audit` prompt. No spend, no ledger write |
| `node .audit/run.js --limit 10` | Live run: calls `claude -p`, then records audited skills in `.audit/state.json` |
| `node .audit/run.js --skills adr,phase` | Audit an explicit set |
| `node .audit/determinism-check.js` | Run the skill determinism scripts; non-zero exit on any failure |
| `bash .audit/install-hook.sh` | Install the pre-push gate into `.git/hooks/` |

- Chunking: `run.js` picks the least-recently-audited skills (default 10, `chunkSize` in `state.json`) so a run never spans all 54 at once.
- Gate: `.audit/hooks/pre-push` runs the determinism check and aborts your push if a script fails (override `git push --no-verify`). The original spec's "PreToolUse hook that blocks merges" is not possible -- PreToolUse gates Claude tool calls, not git merges; the pre-push hook (local) plus the optional CI check (remote) are the real gates.
- CI: `.github/workflows/skill-audit.yml.disabled` is an inert nightly scaffold (propose-only). It never runs until renamed to `.yml` and given `ANTHROPIC_API_KEY`; see its header.

## Branch Protection

No hook enforces branch protection -- not in this repo's config, not in global, and the `git-guardrails` script is not wired in. Protection of `main` / `master` is convention only (global rule: branch first).

- Standing rule: before any commit, if on `main` or `master`, create a feature branch first.
- To actually enforce, wire `.claude/skills/git-guardrails-claude-code/scripts/block-dangerous-git.sh` as a `PreToolUse` `Bash` hook.

## Config Hygiene

- Repo-root `settings.json` / `settings.local.json` are stray: their hook paths and permissions reference a different project (`C:\Users\GreenSide\Documents\Claude-ITect-Skill Update`), not this repo. Claude Code loads `.claude/settings.json` + `.claude/settings.local.json`, so these root copies are inactive cruft -- safe to delete.
- Global `~/.claude/settings.json` `statusLine` also points at that foreign `Claude-ITect-Skill Update` path; broken on this layout. Repoint or remove.
