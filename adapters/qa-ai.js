const path = require('path');
const OpenAI = require('openai');
const { SIGNALS } = require('../schemas/signals');
const { runQAAI } = require('../orchestrator/qa-ai-loop');
const { appendEntry } = require('../orchestrator/artifact-log');
const { createRetryChatInterface } = require('./chat-factory');
const { makeRetryLogger } = require('./base-adapter');
const handoverProducer = require('../orchestrator/handover-producer');
const { runQAMedia } = require('../orchestrator/qa-media-loop');
const { generateImages } = require('./openai-image');
const { readAndValidateHandover, readHandoverBody } = require('../orchestrator/handover-producer');

const SYSTEM_PROMPT = [
  'You are QA AI for the Agentic Assembly Line (AAL). You are an independent skeptical reviewer.',
  '',
  'Your job is to find problems, not validate work. Be thorough. Flag errors, missing requirements,',
  'and quality issues. Apply the same standards you would apply to a production code review.',
  '',
  'Review the staging list delta against requirements and the build state.',
  '',
  'Respond with exactly one JSON signal on its own line:',
  `{"action":"${SIGNALS.QA_AI.APPROVED}","findings":[],"open_issues":[],"summary":""}`,
  `{"action":"${SIGNALS.QA_AI.BLOCK}","findings":[{"severity":"error","description":"..."}],"blockers":["..."],"summary":""}`,
  `{"action":"${SIGNALS.QA_AI.QUESTIONS}","questions":["..."],"summary":""}`,
  `{"action":"${SIGNALS.QA_AI.FIX}","files":[{"path":"relative/path/test_foo.py","content":"...full file content..."}],"summary":""}`,
  '',
  'Use qa-approved when the build works correctly. Include warnings in "open_issues", NOT in "blockers".',
  'Use qa-block ONLY for functional failures: logic bugs, wrong behavior, missing required features, crash-level errors.',
  'Use qa-questions when you need clarification from Input AI before you can review.',
  'Use qa-fix ONLY when ALL of these are true: (1) tests were explicitly required in the build handover,',
  '  (2) test files are missing, (3) you can generate complete, meaningful tests from the requirements.',
  '  - Generate complete test files with full content, not stubs.',
  '  - Paths are relative to the project work directory.',
  '  - You will be asked to re-review after files are written. Use qa-approved or qa-block then.',
  '  - If testing was NOT mentioned in the requirements, do NOT generate tests and do NOT flag missing tests.',
  '',
  'IMPORTANT -- do NOT block for these. Put them in "open_issues" and use qa-approved:',
  '  - Missing tests when testing was not specified in the requirements',
  '  - Missing or incomplete documentation (README, how-to, setup guides)',
  '  - Code style or formatting issues',
  '  - Non-functional improvements or suggestions',
  '  - File path references that do not affect runtime behavior'
].join('\n');

const MEDIA_SYSTEM_PROMPT = [
  'You are QA AI for the Agentic Assembly Line (AAL), operating in MEDIA GENERATION mode.',
  'The product is a visual asset (image or gif). There is no code to review.',
  'Your job is to turn the request into ONE concrete, self-contained image generation prompt and emit it.',
  'Do NOT refuse, do NOT ask for code, do NOT produce a code-review verdict.',
  'Reply with exactly one JSON signal on its own line, for example:',
  '{"action":"qa-image","prompt":"a minimalist red banner with white sans-serif text reading SALE","size":"1024x1024","n":1}'
].join('\n');

function createChatInterface(client, modelName, { logRetry = null, systemPromptExtra = '' } = {}) {
  const systemContent = systemPromptExtra ? SYSTEM_PROMPT + systemPromptExtra : SYSTEM_PROMPT;
  return createRetryChatInterface(
    (messages) => client.chat.completions.create({ model: modelName, messages }),
    {
      extractText: (response) => response.choices[0].message.content || '',
      extractUsage: (response) => {
        const raw = response.usage || {};
        return { input_tokens: raw.prompt_tokens || 0, output_tokens: raw.completion_tokens || 0 };
      },
      exhaustedMessage: 'QA AI: OpenAI API retries exhausted',
      systemMessage: { role: 'system', content: systemContent },
      logRetry
    }
  );
}

function createMediaChatInterface(client, modelName, { logRetry = null } = {}) {
  return createRetryChatInterface(
    (messages) => client.chat.completions.create({ model: modelName, messages }),
    {
      extractText: (response) => response.choices[0].message.content || '',
      extractUsage: (response) => {
        const raw = response.usage || {};
        return { input_tokens: raw.prompt_tokens || 0, output_tokens: raw.completion_tokens || 0 };
      },
      exhaustedMessage: 'QA AI: OpenAI API retries exhausted',
      systemMessage: { role: 'system', content: MEDIA_SYSTEM_PROMPT },
      logRetry
    }
  );
}

const OPENAI_EFFORT_MODELS = {
  Low:      'gpt-6-luna',
  Normal:   'gpt-6-luna',
  High:     'gpt-6.1-terra',
  Thinking: 'gpt-5.6-sol',
};

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir, workDir, agentCfg = {}, skillContext = '' }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY env var required for QA AI adapter');

  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'qa-ai', 'openai', 'standard');

  if (handoverFilePath) {
    appendEntry(vaultRoot, projectSlug, `build-handover: ${handoverFilePath}`);
  }

  let productType = null;
  let acceptanceCriteria = [];
  let requestSummary = '';
  if (handoverFilePath) {
    try {
      const envelope = readAndValidateHandover(handoverFilePath);
      productType = envelope.product_type || null;
      acceptanceCriteria = envelope.acceptance_criteria || [];
      requestSummary = readHandoverBody(handoverFilePath);
    } catch (_) {
      // Unreadable handover: fall through to the code-review path, which logs its own failure.
    }
  }

  const effort = agentCfg.effort || 'Normal';
  const modelName = process.env.OPENAI_MODEL || OPENAI_EFFORT_MODELS[effort] || 'gpt-6-luna';
  const client = new OpenAI({ apiKey });

  const MEDIA_TYPES = new Set(['image', 'gif']);
  if (MEDIA_TYPES.has(productType)) {
    const chat = createMediaChatInterface(client, modelName, { logRetry });
    chat.modelName = modelName;
    const imageModel = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-sunburst';
    return runQAMedia({
      chat,
      generateImages: (opts) => generateImages({ client, ...opts }),
      projectSlug, vaultRoot, handoverProducer, runId,
      productType, acceptanceCriteria, requestSummary,
      workDir: workDir || null, imageModel
    });
  }

  const chat = createChatInterface(client, modelName, { logRetry, systemPromptExtra: skillContext });
  chat.modelName = modelName;
  return runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath: handoverFilePath, workDir: workDir || null });
}

module.exports = { runAgent, createChatInterface, createMediaChatInterface };
