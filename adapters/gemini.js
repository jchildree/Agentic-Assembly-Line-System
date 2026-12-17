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
  'Your role: gather, refine, and validate requirements for the deliverable the owner wants,',
  'then hand off to a downstream producer. You do NOT create the deliverable yourself.',
  'You MAY search the web for subject-matter references (Tier 2+ sources only per ADR-007).',
  '',
  'AAL produces digital deliverables of these types:',
  '- software: an application, library, script, or tool.',
  '- image: a static raster or vector picture (PNG, JPG, SVG).',
  '- gif: an animated GIF.',
  '- architecture: a building / construction design. AAL cannot physically build; it emits',
  '  digital artifacts. Ask the owner which outputs the design must include: rendered images',
  '  or floor-plan diagrams, written construction or specification documents, CAD-style files,',
  '  or a combination. Enumerate each requested output as an acceptance criterion.',
  '- research_paper: a written paper. Capture the required citation format (MLA, APA, Chicago,',
  '  IEEE, etc.) and the output file format, and record them in the summary.',
  '',
  'First determine the product type by asking the owner what they want to create.',
  'Then gather requirements specific to that type. Only software has implementation languages.',
  '',
  'A downstream producer runs on the owner\'s local machine and can read local filesystem paths',
  'directly. When the owner provides a local path (e.g. C:\\Users\\...\\project or /home/user/project),',
  'record it as the project root in your handover summary. Do NOT ask for file contents --',
  'the producer will read the files itself.',
  '',
  'When all requirements are gathered and validated, output this JSON signal on its own line:',
  '{"action":"handover","product_type":"software","languages":["lang1","lang2"],"summary":"One paragraph summary."}',
  '',
  'Set "product_type" to one of: software, image, gif, architecture, research_paper.',
  'Set "languages" to the implementation languages for software; use an empty array [] for all other types.',
  'Set "summary" to a brief summary of all requirements gathered, including type-specific details',
  '(citation format for research_paper, requested output forms for architecture, image format, etc).'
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
  Low:      'gemini-3.1-flash-lite',
  Normal:   'gemini-3.1-flash-lite',
  High:     'gemini-3.8-flash',
  Thinking: 'gemini-3.8-flash',
};

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir, workDir, agentCfg = {}, runsDir = 'runs', skillContext = '' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY env var required for Input AI adapter');

  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'input-ai', 'gemini', 'lite');

  const effort = agentCfg.effort || 'Normal';
  const modelName = process.env.GEMINI_MODEL || GEMINI_EFFORT_MODELS[effort] || 'gemini-3.1-flash-lite';
  const stallMs = agentCfg.timeoutSec ? agentCfg.timeoutSec * 1000 : undefined;

  const genAI = new GoogleGenerativeAI(apiKey);
  const systemInstruction = skillContext ? SYSTEM_PROMPT + skillContext : SYSTEM_PROMPT;
  const modelConfig = { model: modelName, systemInstruction, tools: [{ googleSearch: {} }] };
  if (effort === 'Thinking') {
    modelConfig.generationConfig = { thinkingConfig: { thinkingBudget: -1 } };
  }
  const model = genAI.getGenerativeModel(modelConfig);

  const initialHistory = loadHistory(runsDir, runId);
  const chatOpts = stallMs ? { logRetry, stallMs, initialHistory } : { logRetry, initialHistory };
  const chat = createGeminiChatInterface(model, chatOpts);
  chat.modelName = modelName;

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
