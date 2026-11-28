# Splice SPIFFE Emission Contract into The Question Skills

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Splice one provenance emit instruction per phase/moment into `the-question/skills/investigate/SKILL.md` and `the-question/skills/interrogate-spec/SKILL.md`, per the emission contract in `docs/superpowers/specs/spiffe-provenance.md` Section 6.

**Architecture:** Additions-only to two SKILL.md files. No existing phase logic changes. Each row in the Section 6 emission table maps to one prose emit instruction at the corresponding phase. `investigate/SKILL.md` has pre-existing em-dashes in section headings -- PostToolUse `check-encoding.js` will block any Edit that leaves them; use Write (full rewrite) to fix encoding and add emit steps in one pass.

**Tech Stack:** Markdown (SKILL.md), git/GitHub CLI, bash (verify). No new dependencies.

**Encoding constraint:** PostToolUse `check-encoding.js` scans the entire file after any Write or Edit and exits 2 on em-dash (U+2014), en-dash (U+2013), or smart quotes. `investigate/SKILL.md` has em-dashes in all section headings -- replace every one with `--` in the full rewrite. `interrogate-spec/SKILL.md` is already encoding-clean.

**Save plan to:** `docs/superpowers/plans/2026-07-02-splice-emission-contract.md` as first execution step.

---

## SVID node format (from BOARD.md)

```yaml
id:         spiffe://<project>/<case>/<kind>/<slug>
asserted:   "the claim, in one line"
source:     code:<path:line> | web:<url> | user | inference | prior-case:<id>
method:     observed | quoted | inferred | reproduced | tested
confidence: unverified | corroborated | verified
verify:     "a re-runnable check that re-derives the claim"
```

`kind` options: `subject`, `finding`, `hypothesis`, `question`, `source`, `fix`.
Web sources add `seen: YYYY-MM-DD`. Code and user sources omit it.

---

## Emission contract (spiffe-provenance.md Section 6)

### investigate (by phase)

| Phase | Emits | confidence |
|---|---|---|
| Hypothesis raised | node + `verify:` = experiment that confirms it | `unverified` |
| Corroboration (>=2 independent sources agree) | update | `corroborated` |
| Reproduced -- `verify` passes | update | `verified` |
| Fix-gate | no fix until root-cause finding is green -- provenance is precondition | -- |
| Cross-case recall | imported finding keeps `id:`, adds `#federated`, confidence inherited | -- |

### interrogate-spec (by moment)

| Moment | Emits | confidence |
|---|---|---|
| User answer | `source: user`, `method: observed` | `unverified` |
| Spec decision locked | `method: quoted`, cross-checked | `corroborated` |

---

## File Map

| File | Action |
|------|--------|
| `the-question/skills/investigate/SKILL.md` | Rewrite -- fix em-dashes + add 4 emit blocks |
| `the-question/skills/interrogate-spec/SKILL.md` | Edit -- add 2 emit additions |

---

## Task 1: Splice emission into investigate/SKILL.md

**Files:**
- Rewrite: `the-question/skills/investigate/SKILL.md`

- [ ] **Step 1: Create feature branch off main**

```bash
git checkout main && git pull origin main && git checkout -b feat/the-question-emission-contract
```

- [ ] **Step 2: Read the current file**

```bash
cat "the-question/skills/investigate/SKILL.md"
```

Identify the exact closing sentences of Phase 3, Phase 4, Gate, and Phase 5 before writing.

- [ ] **Step 3: Write the full file**

Use the Write tool with the complete file content. While rewriting, make these two changes simultaneously:

**Change A -- encoding fix:** Replace every em-dash character (the section headings contain them) with `--`. All phase headings (`Phase 1 --`, `Phase 3 --`, etc.) and the Gate heading (`Gate --`) use em-dashes in the current file. Replace all of them.

**Change B -- four emission additions:** Insert each block immediately after the anchor sentence shown.

**Addition 1 -- Phase 3, after the sentence ending "don't block if they're AFK."**

Insert after that sentence:

```text
When pinning each Suspect note, emit a provenance node in frontmatter:

  id:         spiffe://<project>/<case>/hypothesis/<slug>
  asserted:   "<the falsifiable prediction>"
  source:     inference
  method:     inferred
  confidence: unverified
  verify:     "<the experiment that would confirm or rule it out>"

Cross-case recall: when surfacing a Suspect from a prior case, import with
the original id intact, add #federated to tags, and inherit confidence
without re-deriving it.
```

**Addition 2 -- Phase 4, after the sentence ending "live, not just at the end."**

Insert after that sentence:

```text
When >= 2 independent sources or instruments corroborate a Suspect prediction,
update provenance to confidence: corroborated.
```

**Addition 3 -- Gate section, after "The moment a Suspect verdict flips to Confirmed, stop."**

Insert after that sentence:

```text
Before presenting the fix, verify the root-cause finding provenance has reached
confidence: verified -- the verify: check must have passed during Phase 4 or
Phase 2. Provenance is the gate precondition; user consent is its trigger.
```

**Addition 4 -- Phase 5, after the sentence ending "against the original scenario."**

Insert after that sentence:

```text
On pass, update root-cause finding provenance to confidence: verified.
```

- [ ] **Step 4: Verify encoding clean**

```bash
grep -Pn "[^\x00-\x7F]" "the-question/skills/investigate/SKILL.md" && echo "VIOLATIONS -- fix before continuing" || echo "encoding clean"
```

Expected: `encoding clean` (no output from grep, exit 1 triggers the else branch).

- [ ] **Step 5: Verify all four emit additions are present**

```bash
grep -c "confidence: unverified" "the-question/skills/investigate/SKILL.md"
grep -c "confidence: corroborated" "the-question/skills/investigate/SKILL.md"
grep -c "confidence: verified" "the-question/skills/investigate/SKILL.md"
grep -c "federated" "the-question/skills/investigate/SKILL.md"
```

Expected: 1, 1, 2 (Gate + Phase 5), 1.

- [ ] **Step 6: Commit**

```bash
git add "the-question/skills/investigate/SKILL.md"
git commit -m "feat(investigate): splice spiffe emission contract -- provenance emit per phase

Adds provenance emit steps at Phase 3 (hypothesis raised, unverified),
Phase 4 (corroboration, corroborated), Gate (verified precondition for
fix), and Phase 5 (verified on loop pass). Cross-case recall rule added
to Phase 3 board-search paragraph.

Side effect: replaced pre-existing em-dashes in all section headings
with -- (encoding compliance).

No existing phase logic altered -- additions only."
```

---

## Task 2: Splice emission into interrogate-spec/SKILL.md

**Files:**
- Edit: `the-question/skills/interrogate-spec/SKILL.md`

File is encoding-clean. Use two Edit tool calls.

- [ ] **Step 1: Add user-answer emit to Loop step 3**

Find this exact line in the Loop section:

```text
3. Stop and wait for the user's response before continuing.
```

Replace with:

```text
3. Stop and wait for the user's response before continuing. Emit provenance for
   the answer: source: user, method: observed, confidence: unverified.
```

- [ ] **Step 2: Append Provenance section after Error Handling**

The `## Error Handling` section is the last section in the file. Append after it:

```markdown
## Provenance

When a branch resolves -- the answer is specific, internally consistent, and not
contradicted by codebase evidence or prior decisions -- update provenance to
confidence: corroborated, method: quoted. This is the spec-decision-locked emit;
it fires at most once per branch.
```

- [ ] **Step 3: Verify both emit additions present**

```bash
grep -c "source: user" "the-question/skills/interrogate-spec/SKILL.md"
grep -c "corroborated" "the-question/skills/interrogate-spec/SKILL.md"
```

Expected: 1, 1.

- [ ] **Step 4: Commit**

```bash
git add "the-question/skills/interrogate-spec/SKILL.md"
git commit -m "feat(interrogate-spec): splice spiffe emission contract

Adds provenance emit at Loop step 3 (user answer -> unverified) and a
new Provenance section for spec-decision-locked emit (corroborated).

No existing loop logic altered -- additions only."
```

---

## Task 3: Push and open PR

- [ ] **Step 1: Push branch**

```bash
git push -u origin feat/the-question-emission-contract
```

- [ ] **Step 2: Open PR**

```bash
gh pr create \
  --title "feat(the-question): splice spiffe provenance emission contract" \
  --base main \
  --body "Closes #39.

Splices emission contract from spiffe-provenance.md Section 6 into both skills.

investigate additions:
- Phase 3: emit hypothesis node (unverified) + cross-case recall rule
- Phase 4: emit corroboration update when >=2 sources agree
- Gate: verified precondition required before presenting fix
- Phase 5: emit verified update on loop pass

interrogate-spec additions:
- Loop step 3: emit user answer (source: user, method: observed, unverified)
- New Provenance section: spec-decision-locked emit (corroborated)

No existing phase logic altered.
Side effect: fixed pre-existing em-dashes in investigate/SKILL.md headings."
```

---

## Self-review

**Spec coverage:**
- Hypothesis raised -> Phase 3 addition 1: covered
- Corroboration (>=2 sources) -> Phase 4 addition 2: covered
- Reproduced / verify passes -> Phase 5 addition 4: covered
- Fix-gate provenance precondition -> Gate addition 3: covered
- Cross-case recall -> Phase 3 cross-case paragraph (addition 1): covered
- User answer (interrogate-spec) -> Loop step 3 edit: covered
- Spec decision locked (interrogate-spec) -> Provenance section append: covered

**Placeholder scan:** No TBD. All seven spec rows have exact insertion text. Every step has commands with expected output.

**Type consistency:** `confidence` values (`unverified`, `corroborated`, `verified`) match SVID schema in BOARD.md. Field names (`source`, `method`, `verify`, `id`) match. `#federated` matches BOARD.md cross-case recall rule.

**Scope check:** Two files modified, zero files created, zero dependencies added. No logic changed in existing phases.
