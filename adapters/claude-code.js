const path = require('path');
const { execFileSync } = require('child_process');
const { randomUUID } = require('crypto');
const { SIGNALS } = require('../schemas/signals');
const { runBuildAI } = require('../orchestrator/build-ai-loop');
const { makeRetryLogger } = require('./base-adapter');
const handoverProducer = require('../orchestrator/handover-producer');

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

const CLI_TIMEOUT_MS = 10 * 60 * 1000;

function callCli(args) {
  const output = execFileSync('claude', args, {
    timeout: CLI_TIMEOUT_MS,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const json = JSON.parse(output);
  return json;
}

function createChatInterface() {
  let sessionId = null;

  return {
    async sendMessage(content) {
      let json;
      if (!sessionId) {
        const id = randomUUID();
        json = callCli([
          '-p', content,
          '--system-prompt', SYSTEM_PROMPT,
          '--session-id', id,
          '--output-format', 'json'
        ]);
        sessionId = json.session_id || id;
      } else {
        json = callCli([
          '-p', content,
          '--resume', sessionId,
          '--output-format', 'json'
        ]);
        if (json.session_id) sessionId = json.session_id;
      }

      const text = json.result || '';
      const usage = json.usage || {};
      return {
        response: {
          text: () => text,
          usage: {
            input_tokens:  usage.input_tokens  || 0,
            output_tokens: usage.output_tokens || 0
          }
        }
      };
    },

    compress(summaryText) {
      const id = randomUUID();
      const json = callCli([
        '-p', 'Resuming from compressed context. Summary of work completed so far: ' + summaryText,
        '--system-prompt', SYSTEM_PROMPT,
        '--session-id', id,
        '--output-format', 'json'
      ]);
      sessionId = json.session_id || id;
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir }) {
  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'build-ai', 'claude', 'high');
  void logRetry;

  const chat = createChatInterface();

  return runBuildAI({
    chat,
    projectSlug,
    vaultRoot,
    handoverProducer,
    runId,
    inputHandoverPath: handoverFilePath || null
  });
}

module.exports = { runAgent };
