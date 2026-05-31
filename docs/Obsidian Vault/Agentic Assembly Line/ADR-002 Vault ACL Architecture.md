# ADR-002 Vault ACL Architecture

**Status:** ACCEPTED
**Date:** 2026-05-25 (updated 2026-05-26)
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Affected Layers:** Memory - Orchestration - CI

## Context

AAL agents (Input, Build, QA) share one Obsidian vault as memory. Without enforced boundaries, any agent could read or overwrite another agent's memory, breaking the review-independence guarantee ADR-001 establishes (QA must not see Build's reasoning before forming its own). Three isolation models were considered; this ADR records the choice and the enforcement mechanism.

## Decision

Single Obsidian vault at `/vault/` with a two-level zone structure -- global (cross-project) and per-project -- enforced by a pre-write ACL hook (`vault-acl.js`). All memory writes are routed through the Sorter before the ACL hook sees them (ADR-009). The Sorter and the ACL hook are chained, non-bypassable pre-write hooks: the agent originates the write, the Sorter routes and reclassifies, the ACL hook enforces, then it lands. Handovers are exempt -- they are routing signals, not memory; agents write them directly to their own-phase `handover/` zone, validated by the ADR-003 pipeline.

## Considered Alternatives

| Alternative | Rejection Reason |
|-------------|-----------------|
| Separate vault per agent | Breaks single search index, backlink graph, unified git history; cross-agent reads become file-system gymnastics |
| Single vault, no ACL | Any agent can overwrite any memory; destroys review independence |
| Database-backed memory with row-level security | Adds a service dependency; loses Obsidian's plain-text debuggability and git replay |

## Why Single Vault (Not Separate Vaults)

One search index, one backlink graph, one git history. Isolation handled programmatically, not by vault topology.

## Vault Layout

```text
/vault/
  memory/                   <- global: non-project memories + reusable cross-project memories
    input/
    build/
    qa/
  docs/                     <- global docs (cross-project ADRs, skills)
  queries/                  <- global query history
  tools/                    <- global tools, snippets, repos (all projects)
  {project-slug}/           <- per-project (re-instances per project)
    memory/
      input/                <- project-specific Input AI memories
      build/                <- project-specific Build AI memories
      qa/                   <- project-specific QA memories (private, QA-write only)
        pending-review.md   <- Sorter-maintained QA Staging List
    docs/                   <- project docs (ADRs, requirements, drawings, reports, artifacts)
    queries/                <- project-specific queries
    handover/               <- ADR-003 envelope files only
```

**Global memory rule:** `/vault/memory/` stores only non-project state or memories reusable across projects. Project-specific content must land in `/vault/{project-slug}/memory/`. The Sorter (ADR-009) enforces this and reclassifies misrouted writes.

## ACL Enforcement Mechanism

- Each agent identified by `AAL_AGENT_ID` env var (set by orchestrator, adapters cannot override).
- `vault-acl.js` hook runs on every agent write and on `pre-commit`.
- Hook reads `.vault-acl.json` (checked-in, PR-reviewed).
- Violations logged to `/logs/acl-violations.log`.
- Three violations in one run -- orchestrator halts that agent.
- Every write logged to `/logs/vault-writes.jsonl` (agent, path, timestamp, SHA-256).

## Permission Matrix

### Global Zones

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `/vault/memory/input/` | WRITE | READ | READ | WRITE (routing) | READ |
| `/vault/memory/build/` | READ | WRITE | READ | WRITE (routing) | READ |
| `/vault/memory/qa/` | NONE | NONE | WRITE | READ (audit) | READ |
| `/vault/docs/` | READ | READ | READ | READ | READ |
| `/vault/queries/` | WRITE | WRITE | READ | WRITE | READ |
| `/vault/tools/` | READ | WRITE | READ | WRITE | READ |

### Per-Project Zones (`/vault/{project-slug}/`)

| Zone | Input AI | Build AI | QA AI | Sorter | Orchestrator |
|------|----------|----------|-------|--------|-------------|
| `memory/input/` | WRITE | READ | READ | WRITE | READ |
| `memory/build/` | READ | WRITE | READ | WRITE | READ |
| `memory/qa/` | NONE | NONE | WRITE | WRITE (staging) | READ |
| `docs/` | WRITE | WRITE (scoped) | WRITE (reports) | WRITE (routing) | READ |
| `queries/` | WRITE | WRITE | READ | WRITE | READ |
| `handover/` | WRITE own phase | WRITE own phase | WRITE own phase | READ | READ |

QA private memory (`memory/qa/`) is invisible to Input AI and Build AI -- preserves review independence. The Sorter has READ access to the global QA zone for audit purposes only.

## ACL Map (`/vault/.vault-acl.json`)

The hook reads this on every invocation:

```json
{
  "schema_version": "1.1",
  "agents": {
    "input-ai": {
      "write": [
        "{project-slug}/memory/input/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "{project-slug}/handover/PHASE-*-INPUT-TO-*.md",
        "memory/input/**",
        "queries/**"
      ],
      "read": [
        "{project-slug}/memory/input/**",
        "{project-slug}/memory/build/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "{project-slug}/handover/**",
        "memory/input/**",
        "memory/build/**",
        "docs/**",
        "queries/**",
        "tools/**"
      ]
    },
    "build-ai": {
      "write": [
        "{project-slug}/memory/build/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "{project-slug}/handover/PHASE-*-BUILD-TO-*.md",
        "memory/build/**",
        "queries/**",
        "tools/**"
      ],
      "read": [
        "{project-slug}/memory/input/**",
        "{project-slug}/memory/build/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "{project-slug}/handover/**",
        "memory/input/**",
        "memory/build/**",
        "docs/**",
        "queries/**",
        "tools/**"
      ]
    },
    "qa-ai": {
      "write": [
        "{project-slug}/memory/qa/**",
        "{project-slug}/docs/**",
        "{project-slug}/handover/PHASE-*-QA-TO-*.md",
        "memory/qa/**"
      ],
      "read": [
        "{project-slug}/memory/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "{project-slug}/handover/**",
        "memory/**",
        "docs/**",
        "queries/**",
        "tools/**"
      ]
    },
    "sorter": {
      "write": [
        "{project-slug}/memory/input/**",
        "{project-slug}/memory/build/**",
        "{project-slug}/memory/qa/**",
        "{project-slug}/docs/**",
        "{project-slug}/queries/**",
        "memory/input/**",
        "memory/build/**",
        "queries/**",
        "tools/**"
      ],
      "read": [
        "**"
      ]
    },
    "orchestrator": {
      "write": ["_metadata.yml", "{project-slug}/handover/**"],
      "read": ["**"]
    }
  }
}
```

Glob semantics: `**` matches any path depth; `*` matches any path segment. `{project-slug}` is substituted at runtime with the active project identifier.

## Hook Implementation (`/hooks/vault-acl.js`)

```javascript
// Why this hook exists: providers cannot enforce write scopes on themselves.
// One bad write inside the wrong folder corrupts the cross-agent contract.
// This hook is the only mechanism that stops it before the commit lands.

const fs        = require('fs');
const path      = require('path');
const minimatch = require('minimatch');

const VAULT_ROOT    = process.env.AAL_VAULT_ROOT || './vault';
const ACL_FILE      = path.join(VAULT_ROOT, '.vault-acl.json');
const VIOLATION_LOG = './logs/acl-violations.log';
const WRITE_LOG     = './logs/vault-writes.jsonl';

function checkWritePermitted(agentId, relativePath) {
  const acl = JSON.parse(fs.readFileSync(ACL_FILE, 'utf8'));
  const agentRules = acl.agents[agentId];
  if (!agentRules) {
    return { allowed: false, reason: `Unknown agent id: ${agentId}` };
  }
  const matchedPattern = agentRules.write.find(pattern =>
    minimatch(relativePath, pattern)
  );
  if (matchedPattern) {
    return { allowed: true, matchedPattern };
  }
  return {
    allowed: false,
    reason: `Agent '${agentId}' has no write permission for path '${relativePath}'`
  };
}

function recordWrite(agentId, relativePath, contentSha) {
  const entry = {
    timestamp: new Date().toISOString(),
    agent_id: agentId,
    path: relativePath,
    sha256: contentSha
  };
  fs.appendFileSync(WRITE_LOG, JSON.stringify(entry) + '\n');
}

function recordViolation(agentId, relativePath, reason) {
  const line = `${new Date().toISOString()} agent=${agentId} path=${relativePath} reason="${reason}"\n`;
  fs.appendFileSync(VIOLATION_LOG, line);
}

module.exports = { checkWritePermitted, recordWrite, recordViolation };
```

### Three-Strike Rule

If an agent racks up three ACL violations in one orchestrator run, the orchestrator halts that agent and emits an Owner-visible notification. This prevents a misconfigured adapter from quietly corrupting the vault.

## Why Folder-Based ACL (Not File-Based)

File-based ACL requires updating the config on every new file. Folder-based ACL survives additions/reorganizations automatically.

## CI Enforcement

`validate-vault-acl.yml` dry-runs hook against any PR touching `/vault/`. Fails PR on violation.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Review independence enforced mechanically, not by convention | ACL config must be maintained as zones evolve |
| One search index and backlink graph across all agents | Hook latency on every write |
| Plain-text, git-replayable memory | Sorter + ACL form a two-hook pre-write chain to reason about |

## Acceptance and Wire Proof

Per ADR-004 (Governance ADR Ratification), this ADR is ACCEPTED on its decision; wire proof is reclassified to a Phase 02 P0 acceptance criterion, verified at Phase 02 FOCUS -> COMPLETE -- not at ADR acceptance.

### Decision (met at acceptance)

1. Owner sign-off via CODEOWNERS -- met 2026-05-31.
2. Vault layout, permission matrix, `.vault-acl.json` map, and hook contract recorded and internally consistent (matrix and ACL map agree on every zone).

### Wire Proof (Phase 02 P0)

1. `vault-acl.js` implemented and unit-tested against the permission matrix.
2. `.vault-acl.json` checked in and PR-reviewed.
3. CI workflow `validate-vault-acl.yml` dry-runs the hook on PRs touching `/vault/`.

## Risks

| Risk | Mitigation |
|------|------------|
| ACL config drifts from actual zone layout | CI dry-run catches mismatches; `.vault-acl.json` PR-reviewed |
| Hook bug blocks legitimate writes | Violations logged with detail; three-strike halt prevents silent data loss |
| Agent runs without `AAL_AGENT_ID` set | Hook denies the write by default; orchestrator sets the var before every invocation |

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-009 Sorter Memory Routing]]
- [[AAL Vault Folder Layout]]
