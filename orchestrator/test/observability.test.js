const os = require('os');
const path = require('path');
const fs = require('fs');
const { emitVaultWrite, emitAclViolation, emitCostReport, updateDailyRollup } = require('../observability');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-obs-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('emitVaultWrite appends JSONL line', () => {
  emitVaultWrite(tmpDir, { agentId: 'input-ai', filePath: 'proj/memory/input/note.md', sha256: 'abc123' });
  const line = JSON.parse(fs.readFileSync(path.join(tmpDir, 'vault-writes.jsonl'), 'utf8').trim());
  expect(line.agentId).toBe('input-ai');
  expect(line.filePath).toBe('proj/memory/input/note.md');
  expect(line.sha256).toBe('abc123');
  expect(line.at).toBeDefined();
});

test('emitAclViolation appends text line', () => {
  emitAclViolation(tmpDir, { agentId: 'build-ai', filePath: 'proj/memory/qa/secret.md', reason: 'no write perm' });
  const line = fs.readFileSync(path.join(tmpDir, 'acl-violations.log'), 'utf8').trim();
  expect(line).toContain('agent=build-ai');
  expect(line).toContain('proj/memory/qa/secret.md');
});

test('emitCostReport writes JSON file', () => {
  emitCostReport(tmpDir, 'run-007', { total_usd: 3.5, cap_usd: 10, lanes: { 'build-ai': 3.5 } });
  const report = JSON.parse(fs.readFileSync(path.join(tmpDir, 'run-007', 'cost-report.json'), 'utf8'));
  expect(report.total_usd).toBeCloseTo(3.5);
  expect(report.lanes['build-ai']).toBeCloseTo(3.5);
});

test('updateDailyRollup accumulates across calls', () => {
  updateDailyRollup(tmpDir, 2);
  updateDailyRollup(tmpDir, 3);
  const rollup = JSON.parse(fs.readFileSync(path.join(tmpDir, '_daily-cost.json'), 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  expect(rollup[today]).toBeCloseTo(5);
});

test('multiple vault writes append multiple lines', () => {
  emitVaultWrite(tmpDir, { agentId: 'input-ai', filePath: 'a.md', sha256: '111' });
  emitVaultWrite(tmpDir, { agentId: 'build-ai', filePath: 'b.md', sha256: '222' });
  const lines = fs.readFileSync(path.join(tmpDir, 'vault-writes.jsonl'), 'utf8')
    .trim().split('\n').map(l => JSON.parse(l));
  expect(lines).toHaveLength(2);
  expect(lines[1].agentId).toBe('build-ai');
});
