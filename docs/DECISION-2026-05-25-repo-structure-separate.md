# Decision: Separate Repo with Pinned Dependency on Claude-ITect-Skill

**Decision ID:** DECISION-2026-05-25-repo-structure-separate
**Date:** 2026-05-25
**Recorded by:** Joseph Childree (PM / Validation Lead)
**Project:** Agentic Assembly Line (AAL)
**Type:** Operational (repo topology → drives ADR-001, ADR-004)
**Status:** Recorded — encoded in ADR-001 and ADR-004 (PROPOSED)
**Owner answer:** Separate repo, consumes Claude-ITect-Skill as a pinned dependency.

---

## What Was Decided

AAL ships as its own repository (`github.com/jchildree/Agentic-Assembly-Line`). It consumes Claude-ITect-Skill v2.0 as a **version-pinned external dependency**, not as a submodule, not as embedded source. The pin is declared in AAL's `CLAUDE.md` and enforced by an install script that verifies the upstream version on every fresh checkout.

## Why This Choice

- **Clean separation of concerns.** Claude-ITect-Skill is a general-purpose skill pack for any Claude Code project. AAL is a multi-agent orchestration system that happens to use those skills. Mixing them in one repo blurs that line.
- **Independent release cadence.** AAL can ship without waiting for the skill pack to release. The skill pack can iterate without breaking AAL on every push.
- **Pin discipline.** Version-pinning makes upgrade decisions explicit. An AAL release ratifies a specific skill-pack version, with the upgrade path traceable in git history.
- **Smaller blast radius.** A bug in AAL cannot regress users who only want the skill pack, and vice versa.

## Alternatives Rejected

1. **Submodule of Claude-ITect-Skill.** Rejected — submodules have well-known UX friction (forgotten `git submodule update`) and the two repos serve different audiences.
2. **Folder inside Claude-ITect-Skill.** Rejected — bloats the skill pack and forces AAL releases to be skill-pack releases.
3. **Single combined repo.** Rejected — same problem as folder option, with worse repo history smell over time.

## Consequences

- AAL's `package.json` declares Claude-ITect-Skill as a `dependencies` entry with a strict version (e.g. `"claude-itect-skill": "2.0.x"`).
- `CLAUDE.md` declares the minimum-supported Claude-ITect-Skill version at the top.
- The AAL install script verifies the upstream presence and version before any other setup step runs.
- ADR-004 (Phase Registry Binding) reflects this — the registry lives in AAL's own `/docs/phase-status/`, not in the parent skill pack.
- Any skill AAL uses (e.g. `phase-status-skill`, `obsidian-vault`, `caveman`) is consumed by version-pinned reference, never copied.

## Related Artifacts

- `adr/ADR-001-orchestration-multi-provider-federation.md`
- `adr/ADR-004-phase-registry-binding.md`
- `adr/INDEX.md`
- `phase-status/INDEX.md`

## Next Action

Phase 01 deliverable: stand up the AAL repo skeleton with the upstream pin declared. Owner ratifies ADR-001 and ADR-004.

---

**Signed:** Joseph Childree
