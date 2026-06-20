const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');

jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn((q, cb) => cb('user reply')),
    close: jest.fn()
  })
}));

const { runInputAI, sendAndExtract } = require('../input-ai-loop');
const { costUsd } = require('../../config/pricing');

function makeChat(responses) {
  let i = 0;
  return {
    sendMessage: jest.fn().mockImplementation(() => {
      const text = responses[i] || 'continue';
      i++;
      return Promise.resolve({
        response: {
          text: () => text,
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          candidates: [{ groundingMetadata: { groundingChunks: [] } }]
        }
      });
    })
  };
}

function makeProducer(vaultRoot) {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, '---\nfrom_agent: input-ai\n---\nbody', 'utf8');
      return outPath;
    }),
    validateEnvelope: jest.fn(),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug) => {
      return path.join(vaultRoot, slug, 'handover', 'PHASE-03-INPUT-TO-BUILD-test.md');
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

test('sendAndExtract returns text + usage + sources', async () => {
  const chat = makeChat(['hello world']);
  const result = await sendAndExtract(chat, 'hi');
  expect(result.text).toBe('hello world');
  expect(result.usage.tokens_in).toBe(10);
  expect(result.usage.tokens_out).toBe(5);
  expect(result.sources).toEqual([]);
});

test('sendAndExtract extracts web sources from grounding chunks', async () => {
  const chat = {
    sendMessage: jest.fn().mockResolvedValue({
      response: {
        text: () => 'found something',
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3, totalTokenCount: 8 },
        candidates: [{
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://docs.python.org', title: 'Python docs' } },
              { web: { uri: 'https://mdn.mozilla.org', title: 'MDN' } }
            ]
          }
        }]
      }
    })
  };
  const result = await sendAndExtract(chat, 'search web');
  expect(result.sources).toHaveLength(2);
  expect(result.sources[0].url).toBe('https://docs.python.org');
  expect(result.sources[0].tier).toBe(2);
  expect(result.sources[0].confidence).toBe('medium');
});

test('costUsd returns positive number for non-zero tokens', () => {
  expect(costUsd('gemini', { tokens_in: 1000, tokens_out: 500 })).toBeGreaterThan(0);
});

test('costUsd returns 0 for zero tokens', () => {
  expect(costUsd('gemini', { tokens_in: 0, tokens_out: 0 })).toBe(0);
});

test('runInputAI returns OK when Gemini emits completion signal', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-test-'));
  const signal = JSON.stringify({ action: 'handover', languages: ['javascript'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-001',
    priorHandover: null
  });

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(result.costEstimate.provider).toBe('gemini');
  expect(result.costEstimate.tokens_in).toBeGreaterThanOrEqual(0);
  expect(typeof result.reportFilePath).toBe('string');
});

test('runInputAI calls writeHandover with correct fields', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-test2-'));
  const signal = JSON.stringify({ action: 'handover', languages: ['python'], summary: 'Reqs done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-002',
    priorHandover: null
  });

  expect(producer.writeHandover).toHaveBeenCalledTimes(1);
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.from_agent).toBe('input-ai');
  expect(envelope.to_agent).toBe('build-ai');
  expect(envelope.phase_id).toBe('03');
  expect(envelope.languages_declared).toEqual(['python']);
  expect(envelope.status).toBe('READY');
});

test('runInputAI sends QA-returned context when priorHandover is set', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-test3-'));
  const signal = JSON.stringify({ action: 'handover', languages: [], summary: 'Updated.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const handoverPath = path.join(vaultRoot, 'prior-handover.md');
  fs.writeFileSync(handoverPath, 'QA blocker: missing tests.', 'utf8');

  await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-003',
    priorHandover: handoverPath
  });

  const firstCall = chat.sendMessage.mock.calls[0][0];
  expect(typeof firstCall).toBe('string');
  expect(firstCall).toContain('QA blocker: missing tests.');
});

test('runInputAI handles completion signal with braces in summary', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-brace-test-'));
  const signal = JSON.stringify({ action: 'handover', languages: ['javascript'], summary: 'See config {file} for details.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  const result = await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-004',
    priorHandover: null
  });

  expect(result.status).toBe('OK');
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.languages_declared).toEqual(['javascript']);
});

test('runInputAI writes BLOCKED handover when language exceeds ceiling', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test-'));
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: ['javascript'] })
  );

  const signal = JSON.stringify({ action: 'handover', languages: ['python'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-01', priorHandover: null
  });

  expect(producer.writeHandover).toHaveBeenCalledTimes(1);
  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('BLOCKED');
  expect(envelope.blockers.length).toBeGreaterThan(0);
  expect(envelope.blockers[0]).toContain('python');
});

test('runInputAI writes READY handover when all languages are within ceiling', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test2-'));
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: ['javascript', 'python'] })
  );

  const signal = JSON.stringify({ action: 'handover', languages: ['javascript'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-02', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
  expect(envelope.blockers).toHaveLength(0);
});

test('runInputAI writes READY when project.yaml absent (no ceiling)', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test3-'));

  const signal = JSON.stringify({ action: 'handover', languages: ['rust'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-03', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
});

test('runInputAI calls chat.compress() on compression turns', async () => {
  const vaultRoot = require('os').tmpdir();
  let compressCalled = false;
  let turnCount = 0;

  const HANDOVER_SIGNAL = '{"action":"handover","languages":["js"],"summary":"done"}';

  const chat = {
    sendMessage: jest.fn().mockImplementation(async () => {
      turnCount++;
      const text = turnCount >= 11 ? HANDOVER_SIGNAL : 'still going';
      return { response: { text: () => text, usageMetadata: {}, candidates: [] } };
    }),
    compress: (summary) => { compressCalled = true; }
  };

  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat,
    projectSlug: 'test',
    vaultRoot,
    handoverProducer: producer,
    sorter: stubSorter,
    runId: 'run-compress-01',
    priorHandover: null
  });

  expect(compressCalled).toBe(true);
});

test('runInputAI writes READY when permitted_languages is empty (no ceiling)', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ceiling-test4-'));
  fs.mkdirSync(path.join(vaultRoot, 'proj'), { recursive: true });
  fs.writeFileSync(
    path.join(vaultRoot, 'proj', 'project.yaml'),
    yaml.dump({ project_slug: 'proj', permitted_languages: [] })
  );

  const signal = JSON.stringify({ action: 'handover', languages: ['elixir'], summary: 'Done.' });
  const chat = makeChat([signal]);
  const producer = makeProducer(vaultRoot);

  await runInputAI({
    chat, projectSlug: 'proj', vaultRoot,
    handoverProducer: producer, sorter: stubSorter,
    runId: 'run-ceiling-04', priorHandover: null
  });

  const { envelope } = producer.writeHandover.mock.calls[0][0];
  expect(envelope.status).toBe('READY');
});

test('js-yaml is resolvable as a direct project dependency', () => {
  expect(() => require('js-yaml')).not.toThrow();
  const jsYaml = require('js-yaml');
  expect(jsYaml.load('foo: bar')).toEqual({ foo: 'bar' });
});

test('runInputAI seeds start message with README.md content when present in workDir', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-test-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-work-'));
  fs.writeFileSync(path.join(workDir, 'README.md'), '# My Project\nDoes cool things.', 'utf8');

  const handoverSignal = '{"action":"handover","languages":[],"summary":"done"}';
  const captured = [];
  const chat = {
    sendMessage: jest.fn().mockImplementation((msg) => {
      captured.push(msg);
      return Promise.resolve({
        response: {
          text: () => handoverSignal,
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          candidates: [{ groundingMetadata: { groundingChunks: [] } }]
        }
      });
    })
  };

  await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: makeProducer(vaultRoot),
    runId: 'r-readme',
    priorHandover: null,
    workDir
  });

  expect(captured[0]).toContain('README.md');
  expect(captured[0]).toContain('# My Project');
  expect(captured[0]).toContain('Does cool things.');
});

test('runInputAI seeds start message with CLAUDE.md content when present in workDir', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-test-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-work-'));
  fs.writeFileSync(path.join(workDir, 'CLAUDE.md'), 'Build instructions here.', 'utf8');

  const handoverSignal = '{"action":"handover","languages":[],"summary":"done"}';
  const captured = [];
  const chat = {
    sendMessage: jest.fn().mockImplementation((msg) => {
      captured.push(msg);
      return Promise.resolve({
        response: {
          text: () => handoverSignal,
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          candidates: [{ groundingMetadata: { groundingChunks: [] } }]
        }
      });
    })
  };

  await runInputAI({
    chat,
    projectSlug: 'proj',
    vaultRoot,
    handoverProducer: makeProducer(vaultRoot),
    runId: 'r-claude',
    priorHandover: null,
    workDir
  });

  expect(captured[0]).toContain('CLAUDE.md');
  expect(captured[0]).toContain('Build instructions here.');
});
