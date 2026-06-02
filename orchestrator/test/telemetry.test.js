const os = require('os');
const path = require('path');
const fs = require('fs');
const { createTelemetry, EVENTS } = require('../telemetry');

let runsDir, logsDir, t;
beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tel-runs-'));
  logsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tel-logs-'));
  t = createTelemetry({ runsDir, logsDir });
});
afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
  fs.rmSync(logsDir, { recursive: true, force: true });
});

test('VAULT_WRITE appends JSONL line', () => {
  t.emit(EVENTS.VAULT_WRITE, null, { agentId: 'input-ai', filePath: 'proj/note.md', sha256: 'abc' });
  const line = JSON.parse(fs.readFileSync(path.join(logsDir, 'vault-writes.jsonl'), 'utf8').trim());
  expect(line.agentId).toBe('input-ai');
  expect(line.filePath).toBe('proj/note.md');
  expect(line.sha256).toBe('abc');
  expect(line.at).toBeDefined();
});

test('ACL_VIOLATION appends text line', () => {
  t.emit(EVENTS.ACL_VIOLATION, null, { agentId: 'build-ai', filePath: 'proj/qa/secret.md', reason: 'no write perm' });
  const line = fs.readFileSync(path.join(logsDir, 'acl-violations.log'), 'utf8').trim();
  expect(line).toContain('agent=build-ai');
  expect(line).toContain('proj/qa/secret.md');
});

test('COST_REPORT writes JSON file', () => {
  t.emit(EVENTS.COST_REPORT, 'run-007', { total_usd: 3.5, cap_usd: 10, lanes: { 'build-ai': 3.5 } });
  const report = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-007', 'cost-report.json'), 'utf8'));
  expect(report.total_usd).toBeCloseTo(3.5);
  expect(report.lanes['build-ai']).toBeCloseTo(3.5);
});

test('DAILY_ROLLUP accumulates across calls', () => {
  t.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: 2 });
  t.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: 3 });
  const rollup = JSON.parse(fs.readFileSync(path.join(runsDir, '_daily-cost.json'), 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  expect(rollup[today]).toBeCloseTo(5);
});

test('AGENT_INVOCATION writes to both runs and logs (ADR-017)', () => {
  t.emit(EVENTS.AGENT_INVOCATION, 'run-001', {
    agentId: 'build-ai', provider: 'claude', tier: 'ultra',
    tokens_in: 1240, tokens_out: 312, cost_usd: 0.006, status: 'ok'
  });
  const invLine = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8').trim());
  expect(invLine.agent).toBe('build-ai');
  expect(invLine.tier).toBe('ultra');
  expect(invLine.tokens_in).toBe(1240);
  expect(invLine.tokens_out).toBe(312);
  expect(invLine.run_id).toBe('run-001');

  const credLine = JSON.parse(fs.readFileSync(path.join(logsDir, 'credential-use.jsonl'), 'utf8').trim());
  expect(credLine.provider).toBe('claude');
  expect(credLine.cost_usd).toBeCloseTo(0.006);
});

test('AGENT_INVOCATION appends -- does not overwrite', () => {
  t.emit(EVENTS.AGENT_INVOCATION, 'run-001', {
    agentId: 'input-ai', provider: 'gemini', tier: 'lite', tokens_in: 10, tokens_out: 5, cost_usd: 0.001, status: 'ok'
  });
  t.emit(EVENTS.AGENT_INVOCATION, 'run-001', {
    agentId: 'build-ai', provider: 'claude', tier: 'ultra', tokens_in: 20, tokens_out: 8, cost_usd: 0.002, status: 'ok'
  });
  const lines = fs.readFileSync(path.join(runsDir, 'run-001', 'agent-invocations.jsonl'), 'utf8')
    .trim().split('\n');
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]).agent).toBe('input-ai');
  expect(JSON.parse(lines[1]).agent).toBe('build-ai');
});

test('multiple VAULT_WRITE calls append multiple lines', () => {
  t.emit(EVENTS.VAULT_WRITE, null, { agentId: 'input-ai', filePath: 'a.md', sha256: '111' });
  t.emit(EVENTS.VAULT_WRITE, null, { agentId: 'build-ai', filePath: 'b.md', sha256: '222' });
  const lines = fs.readFileSync(path.join(logsDir, 'vault-writes.jsonl'), 'utf8')
    .trim().split('\n').map(l => JSON.parse(l));
  expect(lines).toHaveLength(2);
  expect(lines[1].agentId).toBe('build-ai');
});

test('notification event emits to notifications.jsonl and stderr', () => {
  const spy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
  t.emit(EVENTS.COST_BREACH, 'run-002', { state: 'BUILD_RUNNING' });
  const line = JSON.parse(fs.readFileSync(path.join(logsDir, 'notifications.jsonl'), 'utf8').trim());
  expect(line.event).toBe(EVENTS.COST_BREACH);
  expect(line.runId).toBe('run-002');
  expect(spy).toHaveBeenCalled();
  spy.mockRestore();
});

test('unknown event throws', () => {
  expect(() => t.emit('not_a_real_event', null, {})).toThrow('Unknown telemetry event');
});
