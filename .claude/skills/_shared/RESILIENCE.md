# Resilience (checkpoint + resume)

Shared by skills with long-running, multi-item operations that can be interrupted by an API 500/529/usage-limit error mid-run.

- After each item processed, append a checkpoint via `node .claude/skills/audit/write-checkpoint.js <progress-file> <item> done <count>`. This avoids hallucinated timestamps (the script reads `Date.now()` itself).
- On API error or forced stop: STOP cleanly, do not retry in a loop. Name the next unprocessed item and the checkpoint path.
- On re-invocation, read the progress file first and skip items already marked `done`.
- Delete the progress file when the operation completes successfully.

Each skill picks its own progress-file path (convention: `.claude/state/<skill>-progress.json`) and its own definition of "item." See CLAUDE.md's Long-Workflow Resilience section for the project-wide rule this implements.
