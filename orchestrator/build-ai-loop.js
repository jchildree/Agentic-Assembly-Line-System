const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { checkWritePermitted, recordWrite, recordViolation } = require('../hooks/vault-acl');
const { buildCompletionReport } = require('./build-report');
const { extractSignal, SignalParseError, SignalNotFoundError } = require('./signal-extractor');
const { SIGNALS, hasSignal } = require('../schemas/signals');
const { costUsd } = require('../config/pricing');
const { validateChatInterface } = require('../adapters/chat-interface');
const { appendEntry } = require('./artifact-log');

const COMPRESS_EVERY = 10;

async function runBuildAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, inputHandoverPath }) {
  validateChatInterface(chat, { requires: ['compress'] });
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let turnCount = 0;
  let totalUsage = { model: chat.modelName, tokens_in: 0, tokens_out: 0, tokens_cache_write: 0, tokens_cache_read: 0 };

  let handoverContent = '';
  if (inputHandoverPath && fs.existsSync(inputHandoverPath)) {
    handoverContent = fs.readFileSync(inputHandoverPath, 'utf8');
  }

  const startMessage = handoverContent
    ? `You have received this handover from Input AI:\n\n${handoverContent}\n\nIngest it, review the artifacts, and begin the build.`
    : `Begin build planning for project "${projectSlug}". No prior handover provided -- start with a status check.`;

  try {
    let { text: response, usage } = await sendAndExtractBuild(chat, startMessage);
    accumulate(totalUsage, usage);
    turnCount++;

    while (!hasSignal(response, SIGNALS.BUILD_AI.COMPLETE) && !hasSignal(response, SIGNALS.BUILD_AI.BLOCK)) {
      console.log(`\nBuild AI: ${response}\n`);

      if (turnCount > 0 && turnCount % COMPRESS_EVERY === 0) {
        const { text: summary, usage: cu } = await sendAndExtractBuild(
          chat,
          'Summarize build progress so far. What has been built? What remains?'
        );
        accumulate(totalUsage, cu);
        chat.compress(summary);
        console.log(`[Context compressed at turn ${turnCount}]`);
      }

      const userInput = await ask('Owner: ');
      if (!userInput.trim()) continue;

      const { text: next, usage: u } = await sendAndExtractBuild(chat, userInput);
      accumulate(totalUsage, u);
      response = next;
      turnCount++;
    }

    const costEst = { provider: 'claude', tier: 'high', ...totalUsage, raw: {} };

    if (hasSignal(response, SIGNALS.BUILD_AI.BLOCK)) {
      let signal;
      try {
        signal = extractSignal(response, SIGNALS.BUILD_AI.BLOCK);
      } catch (err) {
        if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
          return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: costEst };
        }
        throw err;
      }
      const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'input-ai', runId, '04');
      const envelope = handoverProducer.buildEnvelope({
        runId, phaseId: '04', fromAgent: 'build-ai', toAgent: 'input-ai',
        status: 'RETURNED',
        acceptanceCriteria: [{ id: 'AC-04-00', description: 'Input AI resolves Build AI questions.' }],
        openQuestions: signal.questions || [],
        blockers: signal.blockers || [],
        confidence: 'low',
        costEstimateUsd: costUsd('claude', totalUsage)
      });
      const reportFilePath = handoverProducer.writeHandover({ envelope, body: 'Build AI has questions for Input AI.', outPath });
      return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
    }

    let signal;
    try {
      signal = extractSignal(response, SIGNALS.BUILD_AI.COMPLETE);
    } catch (err) {
      if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
        return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: costEst };
      }
      throw err;
    }
    const artifacts = (signal.artifacts || []).map(a => ({
      path: a.path,
      sha256: a.sha256 || 'unknown'
    }));

    const reportHtml = buildCompletionReport({
      runId,
      projectSlug,
      summary: signal.summary || 'Build complete.',
      artifacts,
      openIssues: signal.open_issues || []
    });

    const reportDir = path.join(vaultRoot, projectSlug, 'docs');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, 'build-completion-' + runId + '.html');
    const buildAgentId = process.env.AAL_AGENT_ID || 'build-ai';
    const buildRelPath = path.relative(vaultRoot, reportPath).replace(/\\/g, '/');
    if (!buildRelPath.startsWith('..') && !path.isAbsolute(buildRelPath)) {
      const buildAclResult = checkWritePermitted(buildAgentId, buildRelPath);
      if (!buildAclResult.allowed) {
        recordViolation(buildAgentId, buildRelPath, buildAclResult.reason);
        return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: costEst };
      }
    }
    fs.writeFileSync(reportPath, reportHtml, 'utf8');
    appendEntry(vaultRoot, projectSlug, 'build-completion-report: ' + reportPath);

    const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');
    if (!buildRelPath.startsWith('..') && !path.isAbsolute(buildRelPath)) recordWrite(buildAgentId, buildRelPath, reportSha);

    const sourceFiles = [
      ...artifacts,
      { path: `${projectSlug}/docs/build-completion-${runId}.html`, sha256: reportSha }
    ];

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'qa-ai', runId, '04');
    const envelope = handoverProducer.buildEnvelope({
      runId, phaseId: '04', fromAgent: 'build-ai', toAgent: 'qa-ai',
      languages: signal.languages || [],
      sourceFiles,
      acceptanceCriteria: [{ id: 'AC-04-01', description: 'Build complete and reviewed by QA AI.' }],
      costEstimateUsd: costUsd('claude', totalUsage)
    });

    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };

  } finally {
    rl.close();
  }
}

async function sendAndExtractBuild(chat, message) {
  const result = await chat.sendMessage(message);
  const resp = result.response;
  const text = resp.text();
  const usage = resp.usage || {};
  return {
    text,
    usage: {
      tokens_in:          usage.input_tokens                || 0,
      tokens_out:         usage.output_tokens               || 0,
      tokens_cache_write: usage.cache_creation_input_tokens || 0,
      tokens_cache_read:  usage.cache_read_input_tokens     || 0
    }
  };
}

function accumulate(total, delta) {
  total.tokens_in          += delta.tokens_in          || 0;
  total.tokens_out         += delta.tokens_out         || 0;
  total.tokens_cache_write += delta.tokens_cache_write || 0;
  total.tokens_cache_read  += delta.tokens_cache_read  || 0;
}

module.exports = { runBuildAI, sendAndExtractBuild };
