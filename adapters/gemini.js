const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { runWithRetry, makeRetryLogger, DEFAULT_MAX_RETRIES, DEFAULT_MAX_BACKOFF_MS, DEFAULT_BUDGET_MS } = require('./base-adapter');
const { STALL_TIMEOUT_MS } = require('./chat-factory');
const { runInputAI } = require('../orchestrator/input-ai-loop');
const handoverProducer = require('../orchestrator/handover-producer');
const { loadHistory, saveHistory } = require('./gemini-session');

const SYSTEM_PROMPT = [
  'You are Input AI for the Agentic Assembly Line (AAL).',
  '',
  'Drop filler words, pleasantries, and hedging. Keep full sentences and articles. Be direct.',
  '',
  'Your role: gather, refine, and validate project requirements before handover to Build AI.',
  'You do NOT write code, design systems, or create technical implementations.',
  'You MAY search the web for subject-matter references (Tier 2+ sources only per ADR-007).',
  '',
  'Build AI runs on the owner\'s local machine and can read local filesystem paths directly.',
  'When the owner provides a local path (e.g. C:\\Users\\...\\project or /home/user/project),',
  'record it as the project root in your handover summary. Do NOT ask for file contents --',
  'Build AI will read the files itself.',
  '',
  'When all requirements are gathered and validated, output this JSON signal on its own line:',
  '{"action":"handover","languages":["lang1","lang2"],"summary":"One paragraph summary."}',
  '',
  'Replace "languages" with the programming languages this project will use (implementation languages only).',
  'Replace "summary" with a brief summary of all requirements gathered.'
].join('\n');

function createGeminiChatInterface(model, { logRetry = null, retryOptions = {}, stallMs = STALL_TIMEOUT_MS, initialHistory = [] } = {}) {
  let history = Array.isArray(initialHistory) ? initialHistory.slice() : [];
  let geminiChat = model.startChat({ history });

  return {
    async sendMessage(content) {
      const result = await runWithRetry(async () => {
        let stallTimer;
        const stallPromise = new Promise((_, reject) => {
          stallTimer = setTimeout(() => {
            const err = new Error('Provider stall: no response after ' + (stallMs / 1000) + 's');
            err.code = 'STALL';
            reject(err);
          }, stallMs);
        });
        try {
          const res = await Promise.race([geminiChat.sendMessage(content), stallPromise]);
          clearTimeout(stallTimer);
          return { status: 'OK', response: res.response };
        } catch (err) {
          clearTimeout(stallTimer);
          const s = err.status || err.httpStatus;
          if (s === 401 || s === 403) throw err;
          if (s === 429 || (s >= 500 && s < 600)) return { status: 'RETRYABLE', statusCode: s };
          throw err;
        }
      }, { onRetry: logRetry, ...retryOptions });

      if (result.status === 'ERROR') {
        const err = new Error('Input AI: Gemini API retries exhausted');
        err.code = 'RETRY_EXHAUSTED';
        throw err;
      }

      const resp = result.response;
      const modelText = resp.text();
      history.push({ role: 'user', parts: [{ text: content }] });
      history.push({ role: 'model', parts: [{ text: modelText }] });
      return {
        response: {
          text: () => modelText,
          usageMetadata: resp.usageMetadata || {},
          candidates: resp.candidates || []
        }
      };
    },

    getHistory() {
      return history.slice();
    },

    compress(summaryText) {
      history = [
        { role: 'user', parts: [{ text: 'Context summary of conversation so far:' }] },
        { role: 'model', parts: [{ text: summaryText }] }
      ];
      geminiChat = model.startChat({ history });
    }
  };
}

const GEMINI_EFFORT_MODELS = {
  Low:      'gemini-2.0-flash',
  Normal:   'gemini-2.5-flash',
  High:     'gemini-2.5-pro',
  Thinking: 'gemini-2.5-flash',
};

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir, workDir, agentCfg = {}, runsDir = 'runs' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY env var required for Input AI adapter');

  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'input-ai', 'gemini', 'lite');

  const effort = agentCfg.effort || 'Normal';
  const modelName = process.env.GEMINI_MODEL || GEMINI_EFFORT_MODELS[effort] || 'gemini-2.5-flash';
  const stallMs = agentCfg.timeoutSec ? agentCfg.timeoutSec * 1000 : undefined;

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelConfig = { model: modelName, systemInstruction: SYSTEM_PROMPT, tools: [{ googleSearch: {} }] };
  if (effort === 'Thinking') {
    modelConfig.generationConfig = { thinkingConfig: { thinkingBudget: -1 } };
  }
  const model = genAI.getGenerativeModel(modelConfig);

  const initialHistory = loadHistory(runsDir, runId);
  const chatOpts = stallMs ? { logRetry, stallMs, initialHistory } : { logRetry, initialHistory };
  const chat = createGeminiChatInterface(model, chatOpts);

  try {
    return await runInputAI({
      chat,
      projectSlug,
      vaultRoot,
      handoverProducer,
      runId,
      priorHandover: handoverFilePath || null,
      workDir: workDir || null
    });
  } finally {
    if (typeof chat.getHistory === 'function') {
      saveHistory(runsDir, runId, chat.getHistory());
    }
  }
}

module.exports = { runAgent, createGeminiChatInterface };
