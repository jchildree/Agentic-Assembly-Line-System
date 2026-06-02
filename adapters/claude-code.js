const Anthropic = require('@anthropic-ai/sdk');
const { runBuildAI } = require('../orchestrator/build-ai-loop');
const { runWithRetry } = require('./base-adapter');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

const STALL_TIMEOUT_MS = 5 * 60 * 1000;

const SYSTEM_PROMPT = [
  'You are Build AI for the Agentic Assembly Line (AAL).',
  '',
  'Compress reasoning: drop articles, filler, hedging. Fragments acceptable. Short synonyms preferred. (ADR-005 ultra tier.)',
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
  '{"action":"complete","artifacts":[{"path":"relative/path","sha256":"64-char-hex"}],"languages":["lang1"],"summary":"One paragraph summary.","open_issues":[]}',
  '',
  'If you have blocking questions for Input AI, output this signal on its own line:',
  '{"action":"block","questions":["question text"],"blockers":["blocker text"]}'
].join('\n');

function createChatInterface(client, modelName) {
  const history = [];
  return {
    async sendMessage(content) {
      history.push({ role: 'user', content });
      const result = await runWithRetry(async () => {
        let stallTimer;
        const stall = new Promise(resolve => {
          stallTimer = setTimeout(() => resolve({ status: 'RETRYABLE' }), STALL_TIMEOUT_MS);
        });
        try {
          const msg = await Promise.race([
            client.messages.create({
              model: modelName,
              max_tokens: 8192,
              system: SYSTEM_PROMPT,
              messages: history
            }),
            stall
          ]);
          clearTimeout(stallTimer);
          if (msg.status === 'RETRYABLE') return msg;
          const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
          return { status: 'OK', text, usage: msg.usage };
        } catch (err) {
          clearTimeout(stallTimer);
          const s = err.status || err.statusCode;
          if (s === 401 || s === 403) throw err;
          if (s === 429 || (s >= 500 && s < 600)) return { status: 'RETRYABLE' };
          throw err;
        }
      });
      if (result.status === 'ERROR') throw new Error('Build AI: Anthropic API retries exhausted');
      history.push({ role: 'assistant', content: result.text });
      return { response: { text: () => result.text, usage: result.usage } };
    },
    compress(summaryText) {
      history.length = 0;
      history.push(
        { role: 'user', content: 'Resuming from compressed context. Summary of work completed so far:' },
        { role: 'assistant', content: summaryText }
      );
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault' }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY env var required for Build AI adapter');

  const modelName = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
  const client = new Anthropic({ apiKey });
  const chat = createChatInterface(client, modelName);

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
