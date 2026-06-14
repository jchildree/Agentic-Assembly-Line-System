const os = require('os');
const fs = require('fs');
const path = require('path');

let tmpVault;
beforeEach(() => {
  tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), 'acl-test-'));
  process.env.AAL_VAULT_ROOT = tmpVault;
  jest.resetModules();
});
afterEach(() => {
  fs.rmSync(tmpVault, { recursive: true, force: true });
  delete process.env.AAL_VAULT_ROOT;
});

test('checkWritePermitted returns allowed=true when ACL file is absent', () => {
  const { checkWritePermitted } = require('../../hooks/vault-acl');
  const result = checkWritePermitted('input-ai', 'proj/handover/file.md');
  expect(result.allowed).toBe(true);
  expect(result.reason).toBe('acl_not_configured');
});

test('checkWritePermitted returns allowed=false for unknown agent when ACL file exists', () => {
  const aclPath = path.join(tmpVault, '.vault-acl.json');
  fs.writeFileSync(aclPath, JSON.stringify({
    agents: { 'input-ai': { write: ['{project-slug}/handover/**'] } }
  }));
  const { checkWritePermitted } = require('../../hooks/vault-acl');
  const result = checkWritePermitted('unknown-agent', 'proj/handover/file.md');
  expect(result.allowed).toBe(false);
});

test('checkWritePermitted returns allowed=true for agent with matching write pattern', () => {
  const aclPath = path.join(tmpVault, '.vault-acl.json');
  fs.writeFileSync(aclPath, JSON.stringify({
    agents: { 'input-ai': { write: ['{project-slug}/handover/**'] } }
  }));
  const { checkWritePermitted } = require('../../hooks/vault-acl');
  const result = checkWritePermitted('input-ai', 'proj/handover/file.md');
  expect(result.allowed).toBe(true);
});

test('checkWritePermitted returns allowed=false for agent with no matching pattern', () => {
  const aclPath = path.join(tmpVault, '.vault-acl.json');
  fs.writeFileSync(aclPath, JSON.stringify({
    agents: { 'input-ai': { write: ['{project-slug}/handover/**'] } }
  }));
  const { checkWritePermitted } = require('../../hooks/vault-acl');
  const result = checkWritePermitted('input-ai', 'proj/docs/report.html');
  expect(result.allowed).toBe(false);
});
