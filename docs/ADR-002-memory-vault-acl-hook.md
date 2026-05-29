# ADR-002: Memory Architecture -- Single Vault with ACL Hook

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-002
**Status:** PROPOSED
**Date:** 2026-05-25 (updated 2026-05-26)
**Authors:** Joseph Childree
**Affected Layers:** Memory, Orchestration, CI

---

## Context

Three agents on three different providers need a shared memory substrate. From ADR-001 we know providers cannot share in-process context -- handover is filesystem-only -- so the vault carries the project's state across every boundary.

The Owner has elected a single Obsidian vault with per-agent ACLs enforced by a hook, rather than separate vaults or per-vault gitignores. This keeps one history, one search index, one set of backlinks. The trade is that we must enforce write-scope programmatically, because filesystem permissions alone will not survive a git pull or an agent running with broad credentials.

QA AI must be able to read everything Input and Build produce, write its own private analysis notes to a folder no other agent can read, and publish its public review reports to a folder Input and Build can read. Three different permissions, one vault.

All agent writes are routed through the Sorter (ADR-009) before the ACL hook sees them. The Sorter handles classification and routing; the hook enforces permission boundaries.

---

## Decision

**Primary Decision:** Adopt a single Obsidian vault at `/vault/` with a two-level zone structure -- global and per-project -- enforced by a pre-write ACL hook and validated in CI.

| Aspect | Details |
|--------|---------|
| **Storage** | Single Obsidian vault at `/vault/`. Markdown + YAML frontmatter. Git-tracked. |
| **Layout** | Two levels: global zones and per-project zones (re-instanced per project slug). |
| **Enforcement** | `vault-acl.js` hook runs on every agent write and on `pre-commit`. Reads `.vault-acl.json` map. Rejects out-of-scope writes. |
| **Identity** | Each agent identifies itself via `AAL_AGENT_ID` environment variable set by the orchestrator. Adapters must not override. |
| **Sorter integration** | All writes routed through the Sorter (ADR-009) before reaching the ACL hook. |
| **Violations** | Written to `/logs/acl-violations.log` and surfaced in the next orchestrator run summary. Three violations in one run halts that agent. |
| **Audit** | Every write logged to `/logs/vault-writes.jsonl` with agent id, path, timestamp, and SHA-256 of new content. |

---

## Vault Layout

```
/vault/
  memory/                         <- global: non-project or cross-project memories only
    input/
    build/
    qa/
  docs/                           <- global: cross-project ADRs, skills, reference docs
  queries/                        <- global: cross-project query history
  tools/                          <- global: tools, snippets, repos (all projects)
  {project-slug}/                 <- per-project (re-instances per project)
    memory/
      input/                      <- Input AI RAM (recent chats, decisions, docs)
      build/                      <- Build AI RAM (build chats, issues, decisions)
      qa/                         <- QA private memory (invisible to Input and Build)
        pending-review.md         <- Sorter-maintained QA Staging List (ADR-011)
    docs/                         <- project ADRs, requirements, reports, artifacts
    queries/                      <- project query history
    handover/                     <- ADR-003 envelope files only
```

**Global memory rule:** `/vault/memory/` stores only non-project state or memories reusable across projects. Project-specific content must land in `/vault/{project-slug}/memory/`. The Sorter (ADR-009) enforces this and reclassifies misrouted writes.

### Why Folder-Based, Not File-Based

Folder-scoped ACLs survive renames, additions, and reorganizations. File-scoped ACLs require updating the ACL config every time a new file appears -- which is precisely what we are trying to avoid in an agent-driven workflow.

---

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
| `docs/` | WRITE | WRITE (scoped) | READ | WRITE (routing) | READ |
| `queries/` | WRITE | WRITE | READ | WRITE | READ |
| `handover/` | WRITE (own phase) | WRITE (own phase) | WRITE (own phase) | READ | READ |

QA private memory (`memory/qa/`) is invisible to Input AI and Build AI -- preserves review independence. The Sorter has READ access to the global QA zone for audit purposes only.

---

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

---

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

---

## Three-Law Readable-Code Compliance

- **Law 1 (Names reveal intent):** `checkWritePermitted`, `recordViolation`, `AAL_VAULT_ROOT` -- no abbreviations in business logic.
- **Law 2 (One thing):** Each function has one job: check, record-success, record-failure. No multipurpose helpers.
- **Law 3 (Comments explain why):** The header comment explains why the hook exists, not what `fs.readFileSync` does.

---

## Consequences

| Positive | Negative |
|----------|----------|
| One vault = one search, one backlink graph, one git history | A misconfigured ACL map can lock all agents out at once |
| Programmatic enforcement survives git pull and credential drift | One more component in the critical path of every write |
| Audit log enables full forensic replay of any run | Disk usage grows (write log is append-only) |
| QA stays unbiased -- private memory zone is invisible to peers | Three-strike halt could pause a run on a transient bug |
| Sorter reclassifies misrouted global vs project writes automatically | Sorter must stay synchronized with ACL zone definitions |

### Mitigations for the Negatives

- ACL map changes are PR-reviewed (CI enforces this on the file).
- Write-log rotation: monthly, with rotated logs moved to `/logs/archive/`.
- Three-strike halt is auto-resumable once the Owner clears the violation log.

---

## CI Enforcement

`validate-vault-acl.yml` dry-runs the hook against any PR touching `/vault/`. Fails PR on violation.

---

## Related ADRs

- **ADR-001:** Multi-Provider Agent Federation (the orchestrator that sets `AAL_AGENT_ID`)
- **ADR-003:** Handover Protocol -- Provider-Neutral Markdown Envelope (defines the `/handover/` shape)
- **ADR-004:** Phase Registry Binding and Governance (gates that read the vault state)
- **ADR-009:** Sorter Memory Routing (routes all writes before the ACL hook sees them)
- **ADR-011:** QA Event-Driven Monitoring (the QA Staging List in `memory/qa/pending-review.md`)

---

**Signed:** Joseph Childree -- Senior Software Engineer, PM, Validation
