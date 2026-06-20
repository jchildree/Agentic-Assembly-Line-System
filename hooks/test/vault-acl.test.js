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

describe('tenant-scoped layout', () => {
  const { createTenantContext } = require('../../orchestrator/tenant-scope');

  function writeAcl() {
    fs.writeFileSync(path.join(tmpVault, '.vault-acl.json'), JSON.stringify({
      agents: { 'input-ai': { write: ['{project-slug}/handover/**'] } }
    }));
  }

  test('allows a write under the caller tenant prefix matching the pattern', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-a/proj/handover/file.md', ctx);
    expect(result.allowed).toBe(true);
  });

  test('blocks a write whose outer segment is a different tenant', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-b/proj/handover/file.md', ctx);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/tenant/i);
  });

  test('blocks a tenant-prefixed path that does not match the agent pattern', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-a/proj/docs/report.html', ctx);
    expect(result.allowed).toBe(false);
  });

  test('blocks a path with a single-dot traversal segment in the tenant remainder', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    // '.' is a traversal segment the trusted scopedPath must reject, so the
    // rebuild-and-compare fails closed rather than slipping past the guard.
    const result = checkWritePermitted('input-ai', 'tenant-a/./proj/handover/file.md', ctx);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/invalid tenant-scoped path/i);
  });

  test('does not trust a forged tenant context (re-derives scopedPath from tenant id)', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    // A forged context whose scopedPath returns the input verbatim must NOT let
    // a cross-tenant path through -- the hook re-derives a trusted scopedPath
    // from tenantId, so the supplied scopedPath is irrelevant.
    const forged = { tenantId: 'tenant-a', scopedPath: p => p };
    const result = checkWritePermitted('input-ai', 'tenant-b/proj/handover/file.md', forged);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/tenant/i);
  });
});
