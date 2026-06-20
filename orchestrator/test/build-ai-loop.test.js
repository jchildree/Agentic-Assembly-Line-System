const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn((q, cb) => cb('user reply')),
    close: jest.fn()
  })
}));

const { runBuildAI, sendAndExtractBuild } = require('../build-ai-loop');

function makeChat(responses) {
  let i = 0;
  return {
    sendMessage: jest.fn().mockImplementation(() => {
      const text = responses[i] || 'thinking...';
      i++;
      return Promise.resolve({
        response: {
          text: () => text,
          usage: { input_tokens: 10, output_tokens: 5 }
        }
      });
    }),
    compress: jest.fn()
  };
}

function makeProducer(vaultRoot) {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, '---\nfrom_agent: build-ai\n---\nbody', 'utf8');
      return outPath;
    }),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug, from, to) => {
      return path.join(vaultRoot, slug, 'handover', `PHASE-04-${from.toUpperCase()}-TO-${to.toUpperCase()}-test.md`);
    }),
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

const stubSorter = { route: jest.fn().mockReturnValue('proj/docs/'), appendToPendingReview: jest.fn() };

function makeChatWithCache(responses) {
  let i = 0;
  return {
    sendMessage: jest.fn().mockImplementation(() => {
      const text = responses[i] || 'thinking...';
      i++;
      return Promise.resolve({
        response: {
          text: () => text,
          usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 20, cache_read_input_tokens: 100 }
        }
      });
    }),
    compress: jest.fn()
  };
}

test('sendAndExtractBuild returns cache token fields alongside tokens_in/tokens_out', async () => {
  const chat = makeChatWithCache(['hello']);
  const result = await sendAndExtractBuild(chat, 'hi');
  expect(result.usage.tokens_cache_write).toBe(20);
  expect(result.usage.tokens_cache_read).toBe(100);
});

test('runBuildAI accumulates cache tokens into costEstimate', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-cache-'));
  const signal = JSON.stringify({ action: 'complete', artifacts: [], summary: 'Build done.' });
  const chat = makeChatWithCache([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runBuildAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-cache-1', inputHandoverPath: null
  });

  expect(result.costEstimate.tokens_cache_write).toBe(20);
  expect(result.costEstimate.tokens_cache_read).toBe(100);
});

test('sendAndExtractBuild returns text + usage', async () => {
  const chat = makeChat(['hello']);
  const result = await sendAndExtractBuild(chat, 'hi');
  expect(result.text).toBe('hello');
  expect(result.usage.tokens_in).toBe(10);
  expect(result.usage.tokens_out).toBe(5);
});

test('runBuildAI returns OK when Claude emits completion signal', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-test-'));
  const signal = JSON.stringify({ action: 'complete', artifacts: [], summary: 'Build done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runBuildAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-001',
    inputHandoverPath: 'vault/proj/handover/input-handover.md'
  });

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(result.costEstimate.provider).toBe('claude');
  expect(result.costEstimate.tier).toBe('high');
});

test('runBuildAI writes RETURNED handover when Claude emits block signal', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-block-'));
  const signal = JSON.stringify({ action: 'block', questions: ['What framework?'], blockers: [] });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runBuildAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-002',
    inputHandoverPath: null
  });

  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('RETURNED');
  expect(envelope.to_agent).toBe('input-ai');
  expect(envelope.open_questions.length).toBeGreaterThan(0);
});

test('runBuildAI calls writeHandover with correct from/to fields for completion', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'build-loop-fields-'));
  const signal = JSON.stringify({ action: 'complete', artifacts: [{ path: 'src/app.js', sha256: 'a'.repeat(64) }], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runBuildAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-003', inputHandoverPath: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.from_agent).toBe('build-ai');
  expect(envelope.to_agent).toBe('qa-ai');
  expect(envelope.phase_id).toBe('04');
  expect(envelope.source_files.length).toBeGreaterThan(0);
});
