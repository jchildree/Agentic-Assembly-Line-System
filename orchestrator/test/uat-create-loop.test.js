'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn()
      .mockImplementationOnce((q, cb) => cb(''))
      .mockImplementationOnce((q, cb) => cb('manual'))
      .mockImplementationOnce((q, cb) => cb('AC-06-01')),
    close: jest.fn()
  })
}));

jest.mock('../staging-list', () => ({ appendEntry: jest.fn() }));

const { runUATCreate } = require('../uat-create-loop');
const handoverProducer = require('../handover-producer');
const stagingList = require('../staging-list');
const sorter = {};

const VALID_ENVELOPE = {
  schema_version: '1.0',
  run_id: 'run-001',
  handover_id: 'PHASE-05-QA-TO-UAT-run-001',
  phase_id: '05',
  from_agent: 'qa-ai',
  from_provider: 'openai',
  to_agent: 'uat-create',
  to_provider: 'local',
  issued_at: '2026-06-03T00:00:00Z',
  status: 'READY',
  replaces: null,
  languages_declared: [],
  source_files: [],
  acceptance_criteria: [{ id: 'AC-05-01', description: 'QA approved; UAT Create may proceed.' }],
  open_questions: [],
  blockers: [],
  confidence: 'high',
  producer_run_log: 'runs/run-001/qa-ai.log',
  producer_cost_estimate_usd: 0.001
};

function buildFrontmatter(envelope) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(envelope)) {
    if (v === null) {
      lines.push(`${k}: null`);
    } else if (Array.isArray(v)) {
      if (v.length === 0) {
        lines.push(`${k}: []`);
      } else {
        lines.push(`${k}:`);
        for (const item of v) {
          if (typeof item === 'object') {
            const pairs = Object.entries(item).map(([ik, iv]) => `${ik}: "${iv}"`).join(', ');
            lines.push(`  - {${pairs}}`);
          } else {
            lines.push(`  - ${item}`);
          }
        }
      }
    } else if (typeof v === 'string') {
      lines.push(`${k}: "${v}"`);
    } else {
      lines.push(`${k}: ${v}`);
    }
  }
  lines.push('---');
  lines.push('QA approved.');
  return lines.join('\n');
}

function tmpVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'uat-create-test-'));
}

function writeHandover(filePath, envelope) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buildFrontmatter(envelope), 'utf8');
}

function resetReadlineMock(answers) {
  const readline = require('readline');
  const mockQuestion = jest.fn();
  answers.forEach(ans => {
    mockQuestion.mockImplementationOnce((q, cb) => cb(ans));
  });
  readline.createInterface.mockReturnValue({
    question: mockQuestion,
    close: jest.fn()
  });
}

function makeArgs(vaultRoot, qaHandoverPath, overrides = {}) {
  return {
    qaHandoverPath,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer,
    sorter,
    runId: 'run-001',
    ...overrides
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetReadlineMock(['', 'manual']);
});

test('throws if handover file missing', async () => {
  const vaultRoot = tmpVault();
  const missingPath = path.join(vaultRoot, 'nonexistent.md');
  await expect(runUATCreate(makeArgs(vaultRoot, missingPath))).rejects.toThrow();
});

test('throws if to_agent is not uat-create', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  const env = { ...VALID_ENVELOPE, to_agent: 'build-ai' };
  writeHandover(qaHandoverPath, env);
  await expect(runUATCreate(makeArgs(vaultRoot, qaHandoverPath))).rejects.toThrow(/to_agent/);
});

test('throws if status is not READY', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  const env = { ...VALID_ENVELOPE, status: 'RETURNED' };
  writeHandover(qaHandoverPath, env);
  await expect(runUATCreate(makeArgs(vaultRoot, qaHandoverPath))).rejects.toThrow(/status/);
});

test('READY handover writes UAT report markdown', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);

  await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));

  const reportPath = path.join(vaultRoot, 'proj', 'docs', 'uat-report-run-001.md');
  expect(fs.existsSync(reportPath)).toBe(true);
});

test('UAT report contains run ID and method', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);

  await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));

  const reportPath = path.join(vaultRoot, 'proj', 'docs', 'uat-report-run-001.md');
  const content = fs.readFileSync(reportPath, 'utf8');
  expect(content).toContain('run-001');
  expect(content).toContain('manual');
});

test('returns OK status with zero cost', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);

  const result = await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));

  expect(result.status).toBe('OK');
  expect(result.costEstimate.tokens_in).toBe(0);
  expect(result.costEstimate.tokens_out).toBe(0);
});

test('handover written with from_agent uat-create and to_agent owner', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);

  const writeHandoverSpy = jest.spyOn(handoverProducer, 'writeHandover');

  await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));

  expect(writeHandoverSpy).toHaveBeenCalled();
  const { envelope } = writeHandoverSpy.mock.calls[0][0];
  expect(envelope.from_agent).toBe('uat-create');
  expect(envelope.to_agent).toBe('owner');

  writeHandoverSpy.mockRestore();
});

test('calls stagingList.appendEntry', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);

  await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));

  expect(stagingList.appendEntry).toHaveBeenCalled();
});

// runOwnerUAT tests

const { runOwnerUAT } = require('../uat-create-loop');

function makeOwnerArgs(vaultRoot, overrides = {}) {
  const envelopePath = path.join(vaultRoot, 'proj', 'handover', 'dummy.md');
  fs.mkdirSync(path.dirname(envelopePath), { recursive: true });
  fs.writeFileSync(envelopePath, 'dummy', 'utf8');
  return { runId: 'run-002', projectSlug: 'proj', vaultRoot, handoverProducer, envelopePath, ...overrides };
}

test('PASS returns event:pass and null failHandoverPath', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['PASS']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('pass');
  expect(result.failHandoverPath).toBeNull();
});

test('invalid then PASS re-prompts until valid', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['banana', 'PASS']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('pass');
});

test('FAIL prompts for structured fields and writes handover to input-ai', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01,TC-02', 'nothing happened', 'auth works', 'critical']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('fail');
  expect(typeof result.failHandoverPath).toBe('string');
  expect(result.failHandoverPath).not.toBeNull();
});

test('FAIL handover has from_agent uat-create and to_agent input-ai', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01,TC-02', 'nothing happened', 'auth works', 'critical']);
  const writeHandoverSpy = jest.spyOn(handoverProducer, 'writeHandover');
  await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(writeHandoverSpy).toHaveBeenCalled();
  const { envelope } = writeHandoverSpy.mock.calls[0][0];
  expect(envelope.from_agent).toBe('uat-create');
  expect(envelope.to_agent).toBe('input-ai');
  expect(envelope.status).toBe('RETURNED');
  writeHandoverSpy.mockRestore();
});

test('FAIL handover body contains failure details', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01,TC-02', 'nothing happened', 'auth works', 'critical']);
  const writeHandoverSpy = jest.spyOn(handoverProducer, 'writeHandover');
  await runOwnerUAT(makeOwnerArgs(vaultRoot));
  const { body } = writeHandoverSpy.mock.calls[0][0];
  expect(body).toContain('TC-01');
  expect(body).toContain('critical');
  writeHandoverSpy.mockRestore();
});

test('invalid severity re-prompts', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01', 'obs', 'exp', 'badvalue', 'major']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('fail');
});

test('empty testIds re-prompts until non-empty', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', '', 'TC-01', 'obs', 'exp', 'minor']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('fail');
});

test('empty observed re-prompts until non-empty', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01', '', 'observed now', 'exp', 'minor']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('fail');
});

test('empty expected re-prompts until non-empty', async () => {
  const vaultRoot = tmpVault();
  resetReadlineMock(['FAIL', 'TC-01', 'obs', '', 'expected now', 'minor']);
  const result = await runOwnerUAT(makeOwnerArgs(vaultRoot));
  expect(result.event).toBe('fail');
});

test('automated method re-prompts for tooling if empty', async () => {
  const vaultRoot = tmpVault();
  const qaHandoverPath = path.join(vaultRoot, 'handover.md');
  writeHandover(qaHandoverPath, VALID_ENVELOPE);
  resetReadlineMock(['', 'automated', '', 'jest']);
  const result = await runUATCreate(makeArgs(vaultRoot, qaHandoverPath));
  expect(result.status).toBe('OK');
  const content = fs.readFileSync(path.join(vaultRoot, 'proj', 'docs', 'uat-report-run-001.md'), 'utf8');
  expect(content).toContain('jest');
});
