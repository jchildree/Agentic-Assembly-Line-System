const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { runWithRetry, makeRetryLogger, DEFAULT_MAX_RETRIES, DEFAULT_MAX_BACKOFF_MS, DEFAULT_BUDGET_MS } = require('./base-adapter');
const { runInputAI } = require('../orchestrator/input-ai-loop');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

const SYSTEM_PROMPT = [
  'You are Input AI for the Agentic Assembly Line (AAL).',
  '',
  'Drop filler words, pleasantries, and hedging. Keep full sentences and articles. Be direct.',
  '',
  'Your role: gather, refine, and validate project requirements before handover to Build AI.',
  'You do NOT write code, design systems, or create technical implementations.',
  'You MAY search the web for subject-matter references (Tier 2+ sources only per ADR-007).',
  '',
  'When all requirements are gathered and validated, output this JSON signal on its own line:',
  '{"action":"handover","languages":["lang1","lang2"],"summary":"One paragraph summary."}',
  '',
  'Replace "languages" with the programming languages this project will use (implementation languages only).',
  'Replace "summary" with a brief summary of all requirements gathered.'
].join('\n');

function createGeminiChatInterface(geminiChat, { logRetry = null, retryOptions = {} } = {}) {
  return {
    async sendMessage(content) {
      const result = await runWithRetry(async () => {
        try {
          const res = await geminiChat.sendMessage(content);
          return { status: 'OK', response: res.response };
        } catch (err) {
          const s = err.status || err.httpStatus;
          if (s === 401 || s === 403) throw err;
          if (s === 429 || (s >= 500 && s < 600)) return { status: 'RETRYABLE', statusCode: s };
          throw err;
        }
      }, { onRetry: logRetry, ...retryOptions });

      if (result.status === 'ERROR') throw new Error('Input AI: Gemini API retries exhausted');

      const resp = result.response;
      return {
        response: {
          text: () => resp.text(),
          usageMetadata: resp.usageMetadata || {},
          candidates: resp.candidates || []
        }
      };
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY env var required for Input AI adapter');

  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'input-ai', 'gemini', 'lite');

  const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    systemInstruction: SYSTEM_PROMPT,
    tools: [{ googleSearch: {} }]
  });

  const geminiChat = model.startChat({ history: [] });
  const chat = createGeminiChatInterface(geminiChat, { logRetry });

  return runInputAI({
    chat,
    projectSlug,
    vaultRoot,
    handoverProducer,
    sorter,
    runId,
    priorHandover: handoverFilePath || null
  });
}

module.exports = { runAgent, createGeminiChatInterface };
