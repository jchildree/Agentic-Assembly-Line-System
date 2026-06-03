const OpenAI = require('openai');
const { runQAAI } = require('../orchestrator/qa-ai-loop');
const { appendEntry } = require('../orchestrator/staging-list');
const { runWithRetry } = require('./base-adapter');
const handoverProducer = require('../orchestrator/handover-producer');

const STALL_TIMEOUT_MS = 5 * 60 * 1000;

const SYSTEM_PROMPT = [
  'You are QA AI for the Agentic Assembly Line (AAL). You are an independent skeptical reviewer.',
  '',
  'Your job is to find problems, not validate work. Be thorough. Flag errors, missing requirements,',
  'and quality issues. Apply the same standards you would apply to a production code review.',
  '',
  'Review the staging list delta against requirements and the build state.',
  '',
  'Respond with exactly one JSON signal on its own line:',
  '{"action":"qa-approved","findings":[],"open_issues":[],"summary":""}',
  '{"action":"qa-block","findings":[{"severity":"error","description":"..."}],"blockers":["..."],"summary":""}',
  '{"action":"qa-questions","questions":["..."],"summary":""}',
  '',
  'Use qa-approved only when all requirements are demonstrably met with no blocking issues.',
  'Use qa-block when there are errors, missing requirements, or major quality issues.',
  'Use qa-questions when you need clarification from Input AI before you can review.'
].join('\n');

function createChatInterface(client, modelName) {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  return {
    async sendMessage(content) {
      messages.push({ role: 'user', content });
      const result = await runWithRetry(async () => {
        let stallTimer;
        const stall = new Promise(resolve => {
          stallTimer = setTimeout(() => resolve({ status: 'RETRYABLE' }), STALL_TIMEOUT_MS);
        });
        try {
          const completion = await Promise.race([
            client.chat.completions.create({ model: modelName, messages }),
            stall
          ]);
          clearTimeout(stallTimer);
          if (completion.status === 'RETRYABLE') return completion;
          const text = completion.choices[0].message.content || '';
          const usage = {
            input_tokens:  completion.usage.prompt_tokens,
            output_tokens: completion.usage.completion_tokens
          };
          return { status: 'OK', text, usage };
        } catch (err) {
          clearTimeout(stallTimer);
          const s = err.status || err.statusCode;
          if (s === 401 || s === 403) throw err;
          if (s === 429 || (s >= 500 && s < 600)) return { status: 'RETRYABLE' };
          throw err;
        }
      });
      if (result.status === 'ERROR') throw new Error('QA AI: OpenAI API retries exhausted');
      messages.push({ role: 'assistant', content: result.text });
      return { response: { text: () => result.text, usage: result.usage } };
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault' }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY env var required for QA AI adapter');

  if (handoverFilePath) {
    appendEntry(vaultRoot, projectSlug, `build-handover: ${handoverFilePath}`);
  }

  const modelName = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const client = new OpenAI({ apiKey });
  const chat = createChatInterface(client, modelName);

  return runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath: handoverFilePath });
}

module.exports = { runAgent, createChatInterface };
