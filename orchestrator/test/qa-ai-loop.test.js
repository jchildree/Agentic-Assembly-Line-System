const fs = require('fs');
const os = require('os');
const path = require('path');
const { runQAAI } = require('../qa-ai-loop');
const { appendEntry } = require('../artifact-log');

function tmpVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qa-loop-test-'));
}

function makeChat(responseText) {
  return {
    sendMessage: jest.fn().mockResolvedValue({
      response: {
        text: () => responseText,
        usage: { input_tokens: 20, output_tokens: 10 }
      }
    })
  };
}

function makeProducer() {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, '---\nfrom_agent: qa-ai\n---\nbody', 'utf8');
      return outPath;
    }),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug, from, to, runId) =>
      path.join(vaultRoot, slug, 'handover', `PHASE-05-${from.toUpperCase()}-TO-${to.toUpperCase()}-${runId}.md`)
    ),
    buildEnvelope: jest.fn().mockImplementation((opts) => ({
      schema_version: '1.0', run_id: opts.runId, handover_id: `PHASE-${opts.phaseId}-TEST`,
      phase_id: String(opts.phaseId).padStart(2, '0'), from_agent: opts.fromAgent, from_provider: 'test',
      to_agent: opts.toAgent, to_provider: 'test', issued_at: new Date().toISOString(),
      status: opts.status || 'READY', replaces: null,
      languages_declared: opts.languages || [], source_files: opts.sourceFiles || [],
      acceptance_criteria: opts.acceptanceCriteria || [], open_questions: opts.openQuestions || [],
      blockers: opts.blockers || [], confidence: opts.confidence || 'high',
      producer_run_log: `runs/${opts.runId}/test.log`, producer_cost_estimate_usd: opts.costEstimateUsd || 0
    }))
  };
}

test('returns NO-OP when staging list is empty', async () => {
  const vaultRoot = tmpVault();
  const result = await runQAAI({
    chat: makeChat(''),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: makeProducer(),
    runId: 'run-001', buildHandoverPath: null
  });
  expect(result.status).toBe('NO-OP');
  expect(result.envelopeStatus).toBeNull();
});

test('NO-OP still writes a checkpoint', async () => {
  const vaultRoot = tmpVault();
  await runQAAI({
    chat: makeChat(''),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: makeProducer(),
    runId: 'run-001', buildHandoverPath: null
  });
  const listPath = path.join(vaultRoot, 'proj', 'memory', 'qa', 'pending-review.md');
  expect(fs.existsSync(listPath)).toBe(true);
  expect(fs.readFileSync(listPath, 'utf8')).toContain('[CHECKPOINT]');
});

test('qa-approved produces READY handover to uat-create and HTML report', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'build-completion-run-002.html written');
  const signal = JSON.stringify({ action: 'qa-approved', findings: [], open_issues: [], summary: 'All good.' });
  const producer = makeProducer();

  const result = await runQAAI({
    chat: makeChat(signal),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: producer,
    runId: 'run-002', buildHandoverPath: null
  });

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(result.costEstimate.provider).toBe('openai');

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.from_agent).toBe('qa-ai');
  expect(envelope.to_agent).toBe('uat-create');
  expect(envelope.status).toBe('READY');
  expect(envelope.phase_id).toBe('05');

  const reportPath = path.join(vaultRoot, 'proj', 'docs', 'qa-report-run-002.html');
  expect(fs.existsSync(reportPath)).toBe(true);
  expect(fs.readFileSync(reportPath, 'utf8')).toContain('APPROVED');
});

test('qa-block produces RETURNED handover to build-ai', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'some artifact');
  const signal = JSON.stringify({ action: 'qa-block', findings: [{ severity: 'error', description: 'Auth missing' }], blockers: ['no auth'], summary: 'Blocked.' });
  const producer = makeProducer();

  const result = await runQAAI({
    chat: makeChat(signal),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: producer,
    runId: 'run-003', buildHandoverPath: null
  });

  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.to_agent).toBe('build-ai');
  expect(envelope.status).toBe('RETURNED');
  expect(envelope.blockers).toContain('no auth');

  const reportPath = path.join(vaultRoot, 'proj', 'docs', 'qa-report-run-003.html');
  expect(fs.existsSync(reportPath)).toBe(true);
  expect(fs.readFileSync(reportPath, 'utf8')).toContain('BLOCKED');
});

test('qa-questions produces RETURNED handover to input-ai', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'some artifact');
  const signal = JSON.stringify({ action: 'qa-questions', questions: ['What is the auth strategy?'], summary: 'Questions.' });
  const producer = makeProducer();

  const result = await runQAAI({
    chat: makeChat(signal),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: producer,
    runId: 'run-004', buildHandoverPath: null
  });

  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.to_agent).toBe('input-ai');
  expect(envelope.open_questions).toContain('What is the auth strategy?');
});

test('unrecognized signal returns UNRECOGNIZED_SIGNAL status', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'some artifact');
  const result = await runQAAI({
    chat: makeChat('I have no signal for you.'),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: makeProducer(),
    runId: 'run-005', buildHandoverPath: null
  });
  expect(result.status).toBe('UNRECOGNIZED_SIGNAL');
  expect(result.reportFilePath).toBeNull();
});

test('qa-approved reads build handover file when path provided', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'artifact written');

  const handoverPath = path.join(vaultRoot, 'proj', 'handover', 'test-handover.md');
  fs.mkdirSync(path.dirname(handoverPath), { recursive: true });
  fs.writeFileSync(handoverPath, '---\nfrom_agent: build-ai\n---\nBuild done.', 'utf8');

  const signal = JSON.stringify({ action: 'qa-approved', findings: [], open_issues: [], summary: 'OK.' });
  const chat = makeChat(signal);

  await runQAAI({
    chat,
    projectSlug: 'proj', vaultRoot,
    handoverProducer: makeProducer(),
    runId: 'run-006', buildHandoverPath: handoverPath
  });

  const promptArg = chat.sendMessage.mock.calls[0][0];
  expect(promptArg).toContain('Build done.');
});

test('writes checkpoint after qa-approved action', async () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'item');
  const signal = JSON.stringify({ action: 'qa-approved', findings: [], open_issues: [], summary: '' });

  await runQAAI({
    chat: makeChat(signal),
    projectSlug: 'proj', vaultRoot,
    handoverProducer: makeProducer(),
    runId: 'run-007', buildHandoverPath: null
  });

  const listPath = path.join(vaultRoot, 'proj', 'memory', 'qa', 'pending-review.md');
  expect(fs.readFileSync(listPath, 'utf8')).toContain('[CHECKPOINT]');
});
