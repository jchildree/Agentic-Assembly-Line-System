const { GoogleGenerativeAI } = require('@google/generative-ai');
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

async function runAgent({ handoverFilePath, runId, agentId, vaultRoot = 'vault' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY env var required for Input AI adapter');

  const modelName = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    systemInstruction: SYSTEM_PROMPT,
    tools: [{ googleSearch: {} }]
  });

  const chat = model.startChat({ history: [] });
  const projectSlug = process.env.AAL_PROJECT_SLUG || 'default';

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

module.exports = { runAgent };
