'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const matter = require('gray-matter');

// Mock readline before any require of uat-create-loop
jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn(),
    close: jest.fn()
  })
}));

function resetReadlineMock(answers) {
  const readline = require('readline');
  const mockQuestion = jest.fn();
  answers.forEach(ans => {
    mockQuestion.mockImplementationOnce((q, cb) => cb(ans));
  });
  readline.createInterface.mockReturnValue({ question: mockQuestion, close: jest.fn() });
}

const { runUATCreate, runOwnerUAT } = require('../../orchestrator/uat-create-loop');
const handoverProducer = require('../../orchestrator/handover-producer');
const sorter = require('../../orchestrator/sorter');

function tmpVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'uat-wp-'));
}

function writeQAHandover(vaultRoot, projectSlug, runId) {
  const handoverDir = path.join(vaultRoot, projectSlug, 'handover');
  fs.mkdirSync(handoverDir, { recursive: true });
  const filePath = path.join(handoverDir, `PHASE-05-QA-TO-UAT-${runId}.md`);
  const envelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-05-QA-TO-UAT-${runId}`,
    phase_id: '05',
    from_agent: 'qa-ai',
    from_provider: 'openai',
    to_agent: 'uat-create',
    to_provider: 'local',
    issued_at: new Date().toISOString(),
    status: 'READY',
    replaces: null,
    languages_declared: [],
    source_files: [],
    acceptance_criteria: [{ id: 'AC-05-01', description: 'QA approved; UAT Create may proceed.' }],
    open_questions: [],
    blockers: [],
    confidence: 'high',
    producer_run_log: `runs/${runId}/qa-ai.log`,
    producer_cost_estimate_usd: 0.001
  };
  fs.writeFileSync(filePath, matter.stringify('QA approved.', envelope), 'utf8');
  return filePath;
}

// ---------------------------------------------------------------------------
// Group 1: runUATCreate and runOwnerUAT direct wire-proof
// ---------------------------------------------------------------------------

describe('UAT Create wire proof', () => {
  let vaultRoot, runId, qaHandoverPath, writeSpy;

  beforeEach(() => {
    vaultRoot = tmpVault();
    runId = 'wp-run-001';
    qaHandoverPath = writeQAHandover(vaultRoot, 'proj', runId);
    resetReadlineMock(['', 'manual']);
  });

  afterEach(() => {
    fs.rmSync(vaultRoot, { recursive: true, force: true });
    if (writeSpy) { writeSpy.mockRestore(); writeSpy = null; }
  });

  test('runUATCreate writes UAT report to vault', async () => {
    await runUATCreate({ qaHandoverPath, projectSlug: 'proj', vaultRoot, handoverProducer, sorter, runId });
    const reportPath = path.join(vaultRoot, 'proj', 'docs', `uat-report-${runId}.md`);
    expect(fs.existsSync(reportPath)).toBe(true);
    const content = fs.readFileSync(reportPath, 'utf8');
    expect(content).toContain(runId);
    console.log(`Wire proof: UAT report written at ${reportPath}`);
    console.log(`Wire proof: report size ${fs.statSync(reportPath).size} bytes`);
  });

  test('runUATCreate returns OK with zero cost and valid handover envelope', async () => {
    writeSpy = jest.spyOn(handoverProducer, 'writeHandover');
    const result = await runUATCreate({ qaHandoverPath, projectSlug: 'proj', vaultRoot, handoverProducer, sorter, runId });
    expect(result.status).toBe('OK');
    expect(result.costEstimate.tokens_in).toBe(0);
    expect(result.costEstimate.tokens_out).toBe(0);
    const { envelope } = writeSpy.mock.calls[0][0];
    expect(envelope.from_agent).toBe('uat-create');
    expect(envelope.to_agent).toBe('owner');
    expect(envelope.status).toBe('READY');
    expect(envelope.phase_id).toBe('06');
    console.log(`Wire proof: handover from_agent=${envelope.from_agent}, to_agent=${envelope.to_agent}, status=${envelope.status}`);
  });

  test('runOwnerUAT PASS returns event:pass with no fail handover', async () => {
    resetReadlineMock(['PASS']);
    const dummyEnvelope = path.join(vaultRoot, 'dummy.md');
    fs.writeFileSync(dummyEnvelope, 'dummy', 'utf8');
    const result = await runOwnerUAT({ runId, projectSlug: 'proj', vaultRoot, handoverProducer, envelopePath: dummyEnvelope });
    expect(result.event).toBe('pass');
    expect(result.failHandoverPath).toBeNull();
    console.log(`Wire proof: OWNER_UAT PASS -> event=${result.event}`);
  });

  test('runOwnerUAT FAIL writes handover with all 4 structured fields', async () => {
    resetReadlineMock(['FAIL', 'TC-WP-01,TC-WP-02', 'Login form submitted but no redirect occurred', 'Redirect to dashboard after successful login', 'critical']);
    const dummyEnvelope = path.join(vaultRoot, 'dummy.md');
    fs.writeFileSync(dummyEnvelope, 'dummy', 'utf8');
    const result = await runOwnerUAT({ runId, projectSlug: 'proj', vaultRoot, handoverProducer, envelopePath: dummyEnvelope });
    expect(result.event).toBe('fail');
    expect(typeof result.failHandoverPath).toBe('string');
    const body = fs.readFileSync(result.failHandoverPath, 'utf8');
    expect(body).toContain('TC-WP-01');
    expect(body).toContain('Login form submitted');
    expect(body).toContain('Redirect to dashboard');
    expect(body).toContain('critical');
    const { data: envelope } = matter(body);
    expect(envelope.from_agent).toBe('uat-create');
    expect(envelope.to_agent).toBe('input-ai');
    expect(envelope.status).toBe('RETURNED');
    console.log(`Wire proof: OWNER_UAT FAIL -> testIds=TC-WP-01,TC-WP-02, severity=critical`);
    console.log(`Wire proof: FAIL handover written at ${result.failHandoverPath}`);
  });
});

// ---------------------------------------------------------------------------
// Group 2: executeRun end-to-end path wire-proof
// ---------------------------------------------------------------------------

const { executeRun } = require('../../orchestrator');
const { createStub } = require('../../adapters/stub');
const { runAgent: uatRunAgent } = require('../../adapters/uat-create');

describe('executeRun Phase 06 path wire proof', () => {
  let tmpDir, runsDir, logsDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ual-ep-wp-'));
    runsDir = path.join(tmpDir, 'runs');
    logsDir = path.join(tmpDir, 'logs');
    process.env.GEMINI_API_KEY    = 'test-key';
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.OPENAI_API_KEY    = 'test-key';
    resetReadlineMock(['', 'manual']);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(path.join('vault', 'default'), { recursive: true, force: true });
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  test('executeRun with real uat-create adapter reaches OWNER_UAT', async () => {
    const adapters = {
      'input-ai':   createStub({ status: 'OK', costUsd: 0.5 }),
      'build-ai':   createStub({ status: 'OK', costUsd: 1.0 }),
      'qa-ai':      createStub({ status: 'OK', costUsd: 0.5 }),
      'uat-create': { runAgent: uatRunAgent }
    };
    const result = await executeRun({ runId: 'wp-e2e-001', capUsd: 100, adapters, runsDir, logsDir });
    expect(result.state).toBe('OWNER_UAT');
    const reportPath = path.join('vault', 'default', 'docs', 'uat-report-wp-e2e-001.md');
    expect(fs.existsSync(reportPath)).toBe(true);
    console.log(`Wire proof: executeRun final state = ${result.state}`);
    console.log(`Wire proof: UAT report exists at ${reportPath}`);
  });
});
