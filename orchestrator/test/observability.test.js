const os = require('os');
const path = require('path');
const fs = require('fs');
const { emitVaultWrite, emitAclViolation, emitCostReport, updateDailyRollup, emitAgentInvocation } = require('../observability');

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

test('emitAgentInvocation writes JSONL entry with all four ADR-005 fields', () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-inv-test-'));
  emitAgentInvocation(runsDir, 'run-001', {
    agentId:    'build-ai',
    tier:       'ultra',
    tokens_in:  1240,
    tokens_out: 312
  });
  const line = fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8').trim();
  const entry = JSON.parse(line);
  expect(entry.agent).toBe('build-ai');
  expect(entry.tier).toBe('ultra');
  expect(entry.input_tokens).toBe(1240);
  expect(entry.output_tokens).toBe(312);
  expect(entry.run_id).toBe('run-001');
});

test('emitAgentInvocation appends (does not overwrite)', () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-inv-test2-'));
  emitAgentInvocation(runsDir, 'run-001', { agentId: 'input-ai',  tier: 'lite',  tokens_in: 10, tokens_out: 5 });
  emitAgentInvocation(runsDir, 'run-001', { agentId: 'build-ai',  tier: 'ultra', tokens_in: 20, tokens_out: 8 });
  const lines = fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8')
    .trim().split('\n');
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]).agent).toBe('input-ai');
  expect(JSON.parse(lines[1]).agent).toBe('build-ai');
});
