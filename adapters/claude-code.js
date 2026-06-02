const Anthropic = require('@anthropic-ai/sdk');
const { runBuildAI } = require('../orchestrator/build-ai-loop');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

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
      const msg = await client.messages.create({
        model: modelName,
        max_tokens: 8192,
        system: SYSTEM_PROMPT,
        messages: history
      });
      const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
      history.push({ role: 'assistant', content: text });
      return {
        response: {
          text: () => text,
          usage: msg.usage
        }
      };
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, vaultRoot = 'vault' }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY env var required for Build AI adapter');

  const modelName = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
  const client = new Anthropic({ apiKey });
  const chat = createChatInterface(client, modelName);
  const projectSlug = process.env.AAL_PROJECT_SLUG || 'default';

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
