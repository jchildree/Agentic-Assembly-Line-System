const fs        = require('fs');
const path      = require('path');
const { minimatch } = require('minimatch');
const { createTenantContext } = require('../orchestrator/tenant-scope');

const VAULT_ROOT    = process.env.AAL_VAULT_ROOT || './vault';
const ACL_FILE      = path.join(VAULT_ROOT, '.vault-acl.json');
const VIOLATION_LOG = './logs/acl-violations.log';
const WRITE_LOG     = './logs/vault-writes.jsonl';

function checkWritePermitted(agentId, relativePath, tenantContext = null) {
  relativePath = relativePath.replace(/\\/g, '/');
  let acl;
  try {
    acl = JSON.parse(fs.readFileSync(ACL_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { allowed: true, reason: 'acl_not_configured' };
    throw err;
  }
  const agentRules = acl.agents[agentId];
  if (!agentRules) {
    return { allowed: false, reason: 'Unknown agent id: ' + agentId };
  }

  // Phase 10 Task 6 (d): tenant-scoped layout. The path must be
  // <tenant_id>/<project-slug>/... . Validate the tenant prefix structurally
  // via scopedPath (ADR-021) and match ACL patterns against the tenant-relative
  // remainder, so .vault-acl.json keeps its {project-slug} format. Absent a
  // tenantContext, fall through to the legacy single-segment behavior.
  let pathForMatch = relativePath;
  let slug;
  if (tenantContext) {
    const segments = relativePath.split('/');
    const tenantRelative = segments.slice(1).join('/');
    // Re-derive a TRUSTED scopedPath from the tenant id via the single source of
    // truth (ADR-021) -- do NOT trust a scopedPath handed in on the passed
    // object, or a forged context could rebuild the attacker's path verbatim and
    // defeat the check. createTenantContext throws on a missing / unsafe tenant
    // id, and the trusted scopedPath rejects '.'/'..' traversal segments.
    // scopedPath rebuilds <tenant_id>/<rest>; if it does not equal the supplied
    // path, the outer segment is not this tenant -> cross-tenant write blocked.
    let expected;
    try {
      const trusted = createTenantContext(tenantContext && tenantContext.tenantId);
      expected = trusted.scopedPath(tenantRelative);
    } catch (err) {
      return { allowed: false, reason: 'invalid tenant-scoped path: ' + err.message };
    }
    if (expected !== relativePath) {
      return { allowed: false, reason: 'cross-tenant write blocked for tenant \'' + tenantContext.tenantId + '\': ' + relativePath };
    }
    pathForMatch = tenantRelative;
    slug = tenantRelative.split('/')[0];
  } else {
    slug = relativePath.split('/')[0];
  }

  const normalizedPatterns = (agentRules.write || []).map(p => p.replace('{project-slug}', slug));
  const matchedPattern = normalizedPatterns.find(pattern => minimatch(pathForMatch, pattern));
  if (matchedPattern) {
    return { allowed: true, matchedPattern };
  }
  return {
    allowed: false,
    reason: 'Agent \'' + agentId + '\' has no write permission for path \'' + relativePath + '\''
  };
}

function recordWrite(agentId, relativePath, contentSha) {
  const entry = {
    timestamp: new Date().toISOString(),
    agent_id: agentId,
    path: relativePath,
    sha256: contentSha
  };
  fs.mkdirSync(path.dirname(WRITE_LOG), { recursive: true });
  fs.appendFileSync(WRITE_LOG, JSON.stringify(entry) + '\n');
}

function recordViolation(agentId, relativePath, reason) {
  const line = `${new Date().toISOString()} agent=${agentId} path=${relativePath} reason="${reason}"\n`;
  fs.mkdirSync(path.dirname(VIOLATION_LOG), { recursive: true });
  fs.appendFileSync(VIOLATION_LOG, line);
}

module.exports = { checkWritePermitted, recordWrite, recordViolation };
