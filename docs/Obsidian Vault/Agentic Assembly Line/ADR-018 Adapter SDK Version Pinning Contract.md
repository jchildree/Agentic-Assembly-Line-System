# ADR-018 Adapter SDK Version Pinning Contract

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-018
**Status:** ACCEPTED
**Ratified:** 2026-06-01 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Authors:** Joseph Childree
**Affected Layers:** Adapters - CI
**Parent ADR:** ADR-001

---

## Context

ADR-001 lists "pinned SDK versions per adapter" as a risk mitigation for R-14 (provider API breaking changes). This is recorded as a risk mitigation, not a formal decision. Three provider SDKs (Gemini, Anthropic, OpenAI) each have independent release cycles. Without a pinning contract, contributors may use floating version ranges or skip integration tests on bumps. Phase 05 adds a third live SDK dependency, making the informal note insufficient.

---

## Decision

Each provider SDK is pinned to an exact version in `package.json`. No floating ranges (`^` or `~`) are permitted for the three provider SDK packages.

### Pinned Packages

| Adapter | Package | Pin requirement |
|---------|---------|----------------|
| Gemini (Input AI) | `@google/generative-ai` | Exact version in `dependencies` |
| Claude Code (Build AI) | `@anthropic-ai/sdk` | Exact version in `dependencies` |
| OpenAI (QA AI) | `openai` | Exact version in `dependencies` |

### Upgrade Gate

A version bump to any provider SDK requires all three of the following before merge:

1. The adapter's unit and integration test suite passes against the new version.
2. A handover round-trip test (at minimum: envelope produced and validated end-to-end) passes.
3. A `CHANGELOG` entry records the package name, old version, new version, date, and reason.

### Breaking Change Handling

If a provider deprecates an endpoint used by an adapter, the adapter is updated and the upgrade gate passes before the old SDK version reaches its announced end-of-life date. Upgrades are not deferred past end-of-life.

### Version Discovery

Gemini model deprecations (e.g., `gemini-1.5-flash` -> `gemini-2.0-flash`) are separate from SDK version pins. Model versions are set in adapter config, not in `package.json`. SDK version and model version are independent.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Exact pins guarantee reproducible installs | Each SDK upgrade requires explicit testing, not automatic adoption |
| Upgrade gate catches breaking changes before they reach a run | Three separate release cycle watches for the Owner |
| CI `npm ci` uses exact pins; no surprise drift | Old SDK versions accumulate in `package-lock.json` history |

---

## Acceptance Criteria (Phase 07 P0)

1. All three provider SDK packages appear with exact versions (no `^` or `~`) in `package.json`.
2. CI fails if a `^` or `~` prefix is found on any of the three packages.
3. A CHANGELOG entry exists for each SDK version bump that has occurred since Phase 01.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]] -- R-14 risk that motivated this ADR
- [[ADR-001A Input AI Provider Selection]] -- Gemini model version is config, not pinned here
- [[ADR Registry]]
