# planning-skills

Four portable Claude Code skills for planning and executing a project.
This folder is a staging area -- copy the skill directories into any
project's `.claude/skills/`.

| Skill                        | What it does |
|-------------------------------|--------------|
| `recursive-agentic-synthesis` | Front door for "build this whole thing" requests, especially from an idea/image/link. Intakes and interrogates (never guesses), writes a lazy top-level overview as an ADR, then recursively decomposes into sections -> sub-plans -> sub-steps (Sonnet at the top two levels, Haiku from level 3 down, getting less lazy with depth) until every leaf is a `parallel-wave-planning`-sized plan. Hands off to `orchestrator`/`stitch` for execution, then runs an end-to-end visual/spec verification pass against the original ask. |
| `parallel-wave-planning`      | Breaks one whole-project idea into multiple numbered, execution-ready plan docs grouped into parallel waves. Each plan is sized to ~100k execution tokens (+/-10%) so a single execution session finishes before compaction. Emits explicit Consumes/Produces seam contracts + an orchestration index. |
| `orchestrator`                | Executes an existing wave plan. One subagent per plan, dispatched in parallel within a wave, always Sonnet 5 at medium effort. Between waves it drops prior subagent transcripts and re-derives state from the persisted orchestration index + status tracker only, so its own context stays flat across arbitrarily many waves. |
| `stitch`                      | Runs after execution. Verifies each adjacent plan pair fits together with no "scar" -- treats the last ~30% of Plan N through the first ~30% of Plan N+1 as one mini-plan, verifies it, and removes/fixes/wires any integration debt at the seam. |

They build on the existing `superpowers` skills (`writing-plans`,
`executing-plans`, `verification-before-completion`): `parallel-wave-planning`
writes each plan body using `writing-plans`; `orchestrator` drives execution
using `executing-plans` per subagent and calls `stitch` at each wave boundary.

## Install into a project

Copy each skill directory into the target project's `.claude/skills/`:

```powershell
# Windows -- from this folder
Copy-Item -Recurse recursive-agentic-synthesis "<project>\.claude\skills\"
Copy-Item -Recurse parallel-wave-planning      "<project>\.claude\skills\"
Copy-Item -Recurse orchestrator                "<project>\.claude\skills\"
Copy-Item -Recurse stitch                      "<project>\.claude\skills\"
```

```bash
# Unix
cp -r recursive-agentic-synthesis parallel-wave-planning orchestrator stitch "<project>/.claude/skills/"
```

Claude Code auto-discovers nested `.claude/skills/` directories, so once
copied they load automatically when a request matches their description, or on
`/parallel-wave-planning`, `/orchestrator`, and `/stitch`.

## Typical flow

1. `/parallel-wave-planning <project idea or spec>` -> N plans + orchestration
   index + status tracker in `docs/superpowers/plans/`.
2. `/orchestrator` -> executes wave by wave (Sonnet 5, medium effort per plan
   subagent), stitching each wave boundary as it goes.
3. Optionally re-run `/stitch` on any pair by hand if you executed manually
   instead of via `orchestrator`.

## Model policy

Every plan-execution (and seam-stitch, if dispatched as a subagent) subagent
runs on **Sonnet 5 at medium reasoning effort**. `orchestrator` pins both via
the Workflow tool when available; its Agent-tool fallback can only pin the
model, not effort -- see that skill's Step 2b.

## Notes

- SKILL.md files are kept ASCII-only (no em/en-dashes or smart quotes) so they
  pass the `check-encoding` hook present in some of these skill packs.
- The ~100k budget is enforced by a structural heuristic (task/step/file
  counts), not a token counter. The bands are a starting calibration -- adjust
  them per-codebase after the first wave executes (see the skill's calibration
  knob).
