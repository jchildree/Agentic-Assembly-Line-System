const fs = require('fs');
const os = require('os');
const path = require('path');
const { cleanupVault } = require('../vault-cleanup');

function tmpVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aal-vault-'));
}

test('cleanupVault removes the project directory', () => {
  const vaultRoot = tmpVault();
  const projDir = path.join(vaultRoot, 'my-project');
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(path.join(projDir, 'staging.md'), 'data', 'utf8');

  cleanupVault(vaultRoot, 'my-project');

  expect(fs.existsSync(projDir)).toBe(false);
});

test('cleanupVault is a no-op when project directory does not exist', () => {
  const vaultRoot = tmpVault();
  expect(() => cleanupVault(vaultRoot, 'missing-project')).not.toThrow();
});

test('cleanupVault leaves other project directories intact', () => {
  const vaultRoot = tmpVault();
  const projA = path.join(vaultRoot, 'project-a');
  const projB = path.join(vaultRoot, 'project-b');
  fs.mkdirSync(projA, { recursive: true });
  fs.mkdirSync(projB, { recursive: true });
  fs.writeFileSync(path.join(projA, 'file.md'), 'a', 'utf8');
  fs.writeFileSync(path.join(projB, 'file.md'), 'b', 'utf8');

  cleanupVault(vaultRoot, 'project-a');

  expect(fs.existsSync(projA)).toBe(false);
  expect(fs.existsSync(projB)).toBe(true);
});
