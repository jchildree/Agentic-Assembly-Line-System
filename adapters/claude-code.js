const path = require('path');
const { execFile } = require('child_process');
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

const DEFAULT_CLI_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_BUFFER = 50 * 1024 * 1024;

const CLAUDE_EFFORT_MODELS = {
  Low:      'claude-haiku-4-5-20251001',
  Normal:   'claude-sonnet-4-6',
  High:     'claude-opus-4-8',
  Thinking: 'claude-opus-4-8',
};

function createChatInterface({ workDir, autoAcceptPermissions, modelName, cliTimeoutMs, reasoningEffort, skillContext = '' }) {
  const systemPrompt = skillContext ? SYSTEM_PROMPT + skillContext : SYSTEM_PROMPT;
  let sessionId = null;
  const timeoutMs = cliTimeoutMs || DEFAULT_CLI_TIMEOUT_MS;

  function callCli(args) {
    const withModel  = modelName ? [...args, '--model', modelName] : args;
    const withEffort = reasoningEffort ? [...withModel, '--effort', reasoningEffort] : withModel;
    const allArgs = autoAcceptPermissions
      ? [...withEffort, '--dangerously-skip-permissions']
      : withEffort;
    return new Promise((resolve, reject) => {
      execFile('claude', allArgs,
        { timeout: timeoutMs, encoding: 'utf8', maxBuffer: MAX_BUFFER, cwd: workDir || undefined },
        (err, stdout) => {
          // Parse stdout regardless of exit code: the claude CLI does real work
          // (writes files) and reports its result + token usage on stdout, then
          // can still exit non-zero. Trust the PAYLOAD over the exit code -- if a
          // usable result/usage is present, the work (and its spend) is real, so
          // resolve and let the caller's signal-extraction decide success vs
          // ERROR. Only a non-zero exit with no usable payload is a hard failure.
          // (#22: a completed build no longer aborts the run, and its usage is
          // recovered so the spend is costed.)
          let parsed = null;
          if (typeof stdout === 'string' && stdout.length > 0) {
            try { parsed = JSON.parse(stdout); } catch { parsed = null; }
          }
          if (err) {
            if (parsed && (parsed.result != null || parsed.usage != null)) {
              return resolve(parsed);
            }
            // Genuine failure (no payload, or a timeout/kill with empty stdout).
            // Preserve diagnostics so the caller can distinguish exit vs signal.
            err.cliExitCode = typeof err.code === 'number' ? err.code : null;
            err.cliSignal = err.signal || null;
            return reject(err);
          }
          if (parsed == null) {
            return reject(new Error('claude CLI returned unparseable stdout'));
          }
          resolve(parsed);
        }
      );
    });
  }

  return {
    async sendMessage(content) {
      console.log('[AAL] state: BUILD_RUNNING');
      let json;
      if (!sessionId) {
        const id = randomUUID();
        json = await callCli([
          '-p', content,
          '--system-prompt', systemPrompt,
          '--session-id', id,
          '--output-format', 'json'
        ]);
        sessionId = json.session_id || id;
      } else {
        json = await callCli([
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
            input_tokens:                usage.input_tokens                || 0,
            output_tokens:               usage.output_tokens               || 0,
            cache_creation_input_tokens: usage.cache_creation_input_tokens || 0,
            cache_read_input_tokens:     usage.cache_read_input_tokens     || 0
          }
        }
      };
    },

    async compress(summaryText) {
      const id = randomUUID();
      const json = await callCli([
        '-p', 'Resuming from compressed context. Summary of work completed so far: ' + summaryText,
        '--system-prompt', systemPrompt,
        '--session-id', id,
        '--output-format', 'json'
      ]);
      sessionId = json.session_id || id;
    }
  };
}

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault', logsDir, workDir, autoAcceptPermissions = true, agentCfg = {}, skillContext = '' }) {
  const resolvedLogsDir = logsDir || path.join(process.cwd(), 'logs');
  const logRetry = makeRetryLogger(resolvedLogsDir, runId, agentId || 'build-ai', 'claude', 'high');
  void logRetry;

  const effort = agentCfg.effort || 'Normal';
  const modelName = CLAUDE_EFFORT_MODELS[effort] || 'claude-sonnet-4-6';
  const cliTimeoutMs = agentCfg.timeoutSec ? agentCfg.timeoutSec * 1000 : undefined;

  const chat = createChatInterface({ workDir, autoAcceptPermissions, modelName, cliTimeoutMs, reasoningEffort: agentCfg.reasoningEffort, skillContext });
  chat.modelName = modelName;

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
