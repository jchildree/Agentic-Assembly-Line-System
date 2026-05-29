# Insights Report

Tracked insights about how Claude Code works in this project, and the tasks that resolve them. Status values: OPEN | IN PROGRESS | IN REVIEW | DONE.

## Action Items

| # | Insight | Status | Area | Task / Notes |
|---|---------|--------|------|--------------|
| 1 | Long multi-hour workflows die on API 500/529/usage-limit before the final step, wasting completed work (seen across 6+ sessions: /adr-review, /audit, phase-status) | IN PROGRESS | resilience / checkpoints | Implemented 2026-05-28: global "Long-Workflow Resilience" rule in `~/.claude/CLAUDE.md`; 14 skills given a `Resilience (checkpoint + resume)` section (reuse `.claude/skills/audit/write-checkpoint.js`); `.claude/state/*-progress.*` gitignored; feedback memory saved. Remaining: commit |
| 2 | `skills/` (older) and `.claude/skills/` (active, loaded) trees diverged | DONE | git hygiene | Resolved 2026-05-28: stale duplicates removed, then `skills/` fully mirrored to active (54 dirs / 130 files, `diff -rq` identical) |
| 3 | Claude gets blocked mid-task by hooks / protected branches (encoding hook bug blocked ADR edits; tried editing protected main) | DONE | docs / hooks | 2026-05-28: created project `CLAUDE.md` with `## Active Hooks` (project + global layers; real blocker = global PreToolUse python encoding guard), branch-protection note (convention-only), config-hygiene. Deleted stray root `settings.json`/`settings.local.json` (foreign project); repointed global `statusLine` |
| 4 | Want autonomous nightly skill-audit pipeline | DONE (scoped) | automation | 2026-05-28: built local-first `.audit/` pipeline (ledger, chunked runner, dry-run, determinism gate, pre-push hook, inert CI scaffold). Tested 5 skills dry-run + gate pos/neg. Deviations: nightly auto-spend left INERT (contradicts rate-limit goal); auto-fix dropped (audit is propose-only); "PreToolUse blocks merge" replaced with pre-push hook (PreToolUse cannot gate merges) |

## Notes

The report uses Markdown tables. Status values: OPEN | IN PROGRESS | IN REVIEW | DONE.
