# Skill Audit Pipeline

Local-first, manual-run pipeline that audits this repo's skills in rate-limit-safe chunks. No unattended API spend, no auto-applied fixes.

## Parts

| File | Role |
|------|------|
| `state.json` | Ledger: which skills were audited and when (`chunkSize`, `lastRun`, per-skill `lastAudited`) |
| `run.js` | Chunked runner. Selects least-recently-audited skills, builds the `/audit` prompt, invokes `claude -p`, updates the ledger |
| `determinism-check.js` | Runs the skill determinism scripts; exits non-zero if any fail |
| `hooks/pre-push` | Git pre-push gate; runs the determinism check and aborts the push on failure |
| `install-hook.sh` | Copies `hooks/pre-push` into `.git/hooks/` |
| `../.github/workflows/skill-audit.yml.disabled` | Inert CI scaffold for optional nightly runs (propose-only) |

## Usage

```bash
node .audit/run.js --dry-run --limit 5      # preview chunk + prompt, no spend, no ledger write
node .audit/run.js --limit 10               # live: calls claude -p, updates ledger
node .audit/run.js --skills adr,phase       # audit an explicit set
node .audit/run.js --help
```

Dry run is the safe default for inspection: it prints the exact prompt and never calls `claude` or touches the ledger.

## Determinism gate

```bash
node .audit/determinism-check.js   # PASS/FAIL per script, non-zero exit on any fail
bash .audit/install-hook.sh        # wire it into git pre-push (one time)
```

The pre-push hook blocks YOUR push if a determinism script fails. Override with `git push --no-verify` (discouraged).

Note on the original spec: a "PreToolUse hook that blocks merges" is not possible -- PreToolUse hooks gate Claude Code tool calls, not git merges. The pre-push hook (local) plus the optional CI status check (remote) are the real enforcement points.

## Enabling nightly CI

The workflow ships `.disabled` so it never runs. To turn it on, follow the header in `skill-audit.yml.disabled`: rename, add `ANTHROPIC_API_KEY`, accept per-run API cost. It opens a PR with proposals; it does not auto-apply fixes.
