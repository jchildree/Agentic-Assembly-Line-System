const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { SIGNALS } = require('../schemas/signals');
const { runBuildAI } = require('../orchestrator/build-ai-loop');
const { createRetryChatInterface } = require('./chat-factory');
const { makeRetryLogger } = require('./base-adapter');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

const SYSTEM_PROMPT = [
  'You are Build AI for the Agentic Assembly Line (AAL).',
  '',
  'Compress reasoning: drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. (ADR-005 high tier.)',
  '',
  'EXCEPTIONS -- always full prose:',
  '- Handover envelope field values',
  '- Build Completion Report content',
  '- Q&A Report and Question Report content',
  '- Error messages',
  '',
  'Your role: implement the project described in the Input AI handover.',
  'Use ONLY languages declared in languages_declared. Apply Lazy Scaffolding (ADR-010).',
  '',
  'When implementation is complete, output this signal on its own line:',
  `{"action":"${SIGNALS.BUILD_AI.COMPLETE}","artifacts":[{"path":"relative/path","sha256":"64-char-hex"}],"languages":["lang1"],"summary":"One paragraph summary.","open_issues":[]}`,
  '',
  'If you have blocking questions for Input AI, output this signal on its own line:',
  `{"action":"${SIGNALS.BUILD_AI.BLOCK}","questions":["question text"],"blockers":["blocker text"]}`
].join('\n');

function createChatInterface(client, modelName, { logRetry = null } = {}) {
  return createRetryChatInterface(
    (messages) => client.messages.create({
      model: modelName,
      max_tokens: 8192,
      system: SYSTEM_PROMPT,
      messages
    }),
    {
      extractText: (msg) => msg.content.filter(b => b.type === 'text').map(b => b.text).join(''),
      extractUsage: (msg) => ({ input_tokens: msg.usage.input_tokens || 0, output_tokens: msg.usage.output_tokens || 0 }),
      exhaustedMessage: 'Build AI: Anthropic API retries exhausted',
      logRetry,
      onCompress: (history, summaryText) => {
        history.length = 0;
        history.push(
          { role: 'user', content: 'Resuming from compressed context. Summary of work completed so far:' },
          { role: 'assistant', content: summaryText }
        );
      }
    }
  );
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY env var required for Build AI adapter');

  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'build-ai', 'claude', 'high');

  const modelName = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
  const client = new Anthropic({ apiKey });
  const chat = createChatInterface(client, modelName, { logRetry });

  return runBuildAI({
    chat,
    projectSlug,
    vaultRoot,
    handoverProducer,
    sorter,
    runId,
    inputHandoverPath: handoverFilePath || null
  });
}

module.exports = { runAgent };
