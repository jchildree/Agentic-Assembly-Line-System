const fs        = require('fs');
const path      = require('path');
const { minimatch } = require('minimatch');

const VAULT_ROOT    = process.env.AAL_VAULT_ROOT || './vault';
const ACL_FILE      = path.join(VAULT_ROOT, '.vault-acl.json');
const VIOLATION_LOG = './logs/acl-violations.log';
const WRITE_LOG     = './logs/vault-writes.jsonl';

function checkWritePermitted(agentId, relativePath) {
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
  const slug = relativePath.split('/')[0];
  const normalizedPatterns = (agentRules.write || []).map(p => p.replace('{project-slug}', slug));
  const matchedPattern = normalizedPatterns.find(pattern => minimatch(relativePath, pattern));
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
