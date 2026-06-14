'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { createTelemetry, EVENTS } = require('../orchestrator/telemetry');

describe('telemetry handlers', () => {
  let tmp, telemetry;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tel-'));
    telemetry = createTelemetry({
      runsDir: path.join(tmp, 'runs'),
      logsDir: path.join(tmp, 'logs')
    });
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('COST_REPORT writes cost-report.json', () => {
    telemetry.emit(EVENTS.COST_REPORT, 'run-1', { total_usd: 0.5 });
    const p = path.join(tmp, 'runs', 'run-1', 'cost-report.json');
    expect(JSON.parse(fs.readFileSync(p, 'utf8')).total_usd).toBe(0.5);
  });

  it('AGENT_INVOCATION writes correct fields to agent-invocations.jsonl and credential-use.jsonl', () => {
    const payload = {
      agentId: 'input-ai', provider: 'gemini', tier: 'lite',
      tokens_in: 100, tokens_out: 50, cost_usd: 0.01
    };
    telemetry.emit(EVENTS.AGENT_INVOCATION, 'run-1', payload);
    const invPath = path.join(tmp, 'runs', 'run-1', 'agent-invocations.jsonl');
    const credPath = path.join(tmp, 'logs', 'credential-use.jsonl');
    const entry = JSON.parse(fs.readFileSync(invPath, 'utf8').trim());
    expect(entry.agent).toBe('input-ai');
    expect(entry.provider).toBe('gemini');
    expect(entry.tokens_in).toBe(100);
    expect(entry.cost_usd).toBe(0.01);
    expect(entry.status).toBe('ok');
    expect(fs.existsSync(credPath)).toBe(true);
  });

  it('DAILY_ROLLUP accumulates cost across two calls', () => {
    telemetry.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: 0.10 });
    telemetry.emit(EVENTS.DAILY_ROLLUP, null, { costUsd: 0.20 });
    const data = JSON.parse(
      fs.readFileSync(path.join(tmp, 'runs', '_daily-cost.json'), 'utf8')
    );
    const today = new Date().toISOString().slice(0, 10);
    expect(data[today]).toBeCloseTo(0.30);
  });

  it('COST_BREACH writes to notifications.jsonl', () => {
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
    telemetry.emit(EVENTS.COST_BREACH, 'run-1', { state: 'BUILD_RUNNING' });
    const p = path.join(tmp, 'logs', 'notifications.jsonl');
    expect(fs.existsSync(p)).toBe(true);
    const line = JSON.parse(fs.readFileSync(p, 'utf8').trim());
    expect(line.event).toBe(EVENTS.COST_BREACH);
    stderrSpy.mockRestore();
  });

  it('VAULT_WRITE appends to vault-writes.jsonl', () => {
    telemetry.emit(EVENTS.VAULT_WRITE, null, { agentId: 'build-ai', filePath: '/vault/proj/foo.md' });
    const p = path.join(tmp, 'logs', 'vault-writes.jsonl');
    expect(fs.existsSync(p)).toBe(true);
  });

  it('ACL_VIOLATION appends structured entry to acl-violations.log', () => {
    telemetry.emit(EVENTS.ACL_VIOLATION, null, {
      agentId: 'build-ai', filePath: '/forbidden', reason: 'out of scope'
    });
    const p = path.join(tmp, 'logs', 'acl-violations.log');
    const line = fs.readFileSync(p, 'utf8').trim();
    expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(line).toContain('agent=build-ai');
    expect(line).toContain('path=/forbidden');
    expect(line).toContain('reason="out of scope"');
  });

  it('unknown event throws', () => {
    expect(() => telemetry.emit('GHOST_EVENT', 'run-1', {}))
      .toThrow('Unknown telemetry event: GHOST_EVENT');
  });
});
