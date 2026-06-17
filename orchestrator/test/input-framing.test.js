const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('readline', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn((q, cb) => cb('user reply')),
    close: jest.fn()
  })
}));

const { runInputAI } = require('../input-ai-loop');

const HANDOVER_SIGNAL = '{"action":"handover","languages":[],"summary":"done"}';

function makeCapturingChat() {
  const captured = [];
  return {
    captured,
    sendMessage: jest.fn().mockImplementation((msg) => {
      captured.push(msg);
      return Promise.resolve({
        response: {
          text: () => HANDOVER_SIGNAL,
          usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
          candidates: [{ groundingMetadata: { groundingChunks: [] } }]
        }
      });
    })
  };
}

function makeProducer(envelopeOrThrow) {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, 'body', 'utf8');
      return outPath;
    }),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug) =>
      path.join(vaultRoot, slug, 'handover', 'h.md')),
    buildEnvelope: jest.fn().mockImplementation((opts) => ({
      from_agent: opts.fromAgent, to_agent: opts.toAgent,
      phase_id: '03', status: opts.status || 'READY',
      languages_declared: opts.languages || [], blockers: opts.blockers || []
    })),
    readAndValidateHandover: jest.fn().mockImplementation(() => {
      if (envelopeOrThrow instanceof Error) throw envelopeOrThrow;
      return envelopeOrThrow;
    })
  };
}

function writePrior(vaultRoot, content) {
  const p = path.join(vaultRoot, 'prior.md');
  fs.writeFileSync(p, content, 'utf8');
  return p;
}

test('build-ai return frames the message as Build AI and embeds its questions/blockers', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-build-'));
  const chat = makeCapturingChat();
  const producer = makeProducer({ from_agent: 'build-ai', open_questions: ['Which database?'], blockers: ['schema missing'] });
  const prior = writePrior(vaultRoot, 'raw build envelope');

  await runInputAI({ chat, projectSlug: 'proj', vaultRoot, handoverProducer: producer, runId: 'r-b', priorHandover: prior });

  const first = chat.captured[0];
  expect(first).toMatch(/Build AI/);
  expect(first).toContain('Which database?');
  expect(first).toContain('schema missing');
  expect(first).not.toMatch(/QA has returned/);
});

test('qa-ai return keeps QA framing', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-qa-'));
  const chat = makeCapturingChat();
  const producer = makeProducer({ from_agent: 'qa-ai', open_questions: ['Add tests?'], blockers: [] });
  const prior = writePrior(vaultRoot, 'raw qa envelope');

  await runInputAI({ chat, projectSlug: 'proj', vaultRoot, handoverProducer: producer, runId: 'r-q', priorHandover: prior });

  const first = chat.captured[0];
  expect(first).toMatch(/QA/);
  expect(first).not.toMatch(/Build AI returned/);
});

test('qa findings written to the handover body reach Input AI even when open_questions is generic', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-body-'));
  const chat = makeCapturingChat();
  const producer = makeProducer({ from_agent: 'qa-ai', open_questions: ['Clarify scope?'], blockers: [] });
  const prior = writePrior(vaultRoot, '---\nfrom_agent: qa-ai\n---\nFINDING: null deref at parser.js:42');

  await runInputAI({ chat, projectSlug: 'proj', vaultRoot, handoverProducer: producer, runId: 'r-body', priorHandover: prior });

  const first = chat.captured[0];
  expect(first).toContain('null deref at parser.js:42');
  expect(first).toMatch(/do NOT ask the owner/);
});

test('malformed envelope falls back to neutral framing embedding raw content, no throw', async () => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-bad-'));
  const chat = makeCapturingChat();
  const producer = makeProducer(new Error('invalid envelope'));
  const prior = writePrior(vaultRoot, 'UNPARSEABLE-RAW-MARKER');

  const result = await runInputAI({ chat, projectSlug: 'proj', vaultRoot, handoverProducer: producer, runId: 'r-bad', priorHandover: prior });

  expect(result.status).toBe('OK');
  expect(chat.captured[0]).toContain('UNPARSEABLE-RAW-MARKER');
});
