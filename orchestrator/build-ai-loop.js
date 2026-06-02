const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { buildCompletionReport } = require('./build-report');

const COMPLETION_SIGNAL = '"action":"complete"';
const BLOCK_SIGNAL = '"action":"block"';
const COMPRESS_EVERY = 10;

const PRICE_IN_PER_M  = 0.003;
const PRICE_OUT_PER_M = 0.015;

async function runBuildAI({ chat, projectSlug, vaultRoot, handoverProducer, sorter, runId, inputHandoverPath }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let turnCount = 0;
  let totalUsage = { tokens_in: 0, tokens_out: 0 };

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

    while (!response.includes(COMPLETION_SIGNAL) && !response.includes(BLOCK_SIGNAL)) {
      console.log(`\nBuild AI: ${response}\n`);

      if (turnCount > 0 && turnCount % COMPRESS_EVERY === 0) {
        const { text: summary, usage: cu } = await sendAndExtractBuild(
          chat,
          'Summarize build progress so far. What has been built? What remains?'
        );
        accumulate(totalUsage, cu);
        console.log(`[Context compressed at turn ${turnCount}]`);
      }

      const userInput = await ask('Owner: ');
      if (!userInput.trim()) continue;

      const { text: next, usage: u } = await sendAndExtractBuild(chat, userInput);
      accumulate(totalUsage, u);
      response = next;
      turnCount++;
    }

    const costEst = { provider: 'claude', tier: 'ultra', usd: costUsd(totalUsage), ...totalUsage, raw: {} };

    if (response.includes(BLOCK_SIGNAL)) {
      const signal = extractSignal(response, 'block');
      const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'input-ai', runId);
      const envelope = {
        schema_version: '1.0',
        run_id: runId,
        handover_id: `PHASE-04-BUILD-TO-INPUT-${runId}`,
        phase_id: '04',
        from_agent: 'build-ai',
        from_provider: 'claude-code',
        to_agent: 'input-ai',
        to_provider: 'gemini',
        issued_at: new Date().toISOString(),
        status: 'RETURNED',
        replaces: null,
        languages_declared: [],
        source_files: [],
        acceptance_criteria: [{ id: 'AC-04-00', description: 'Input AI resolves Build AI questions.' }],
        open_questions: signal.questions || [],
        blockers: signal.blockers || [],
        confidence: 'low',
        producer_run_log: `runs/${runId}/build-ai.log`,
        producer_cost_estimate_usd: costEst.usd
      };
      const reportFilePath = handoverProducer.writeHandover({ envelope, body: 'Build AI has questions for Input AI.', outPath });
      return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
    }

    const signal = extractSignal(response, 'complete');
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
    const reportPath = path.join(reportDir, `build-completion-${runId}.html`);
    fs.writeFileSync(reportPath, reportHtml, 'utf8');

    const crypto = require('crypto');
    const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');

    const sourceFiles = [
      ...artifacts,
      { path: `${projectSlug}/docs/build-completion-${runId}.html`, sha256: reportSha }
    ];

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'build-ai', 'qa-ai', runId);
    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-04-BUILD-TO-QA-${runId}`,
      phase_id: '04',
      from_agent: 'build-ai',
      from_provider: 'claude-code',
      to_agent: 'qa-ai',
      to_provider: 'openai',
      issued_at: new Date().toISOString(),
      status: 'READY',
      replaces: null,
      languages_declared: signal.languages || [],
      source_files: sourceFiles,
      acceptance_criteria: [{ id: 'AC-04-01', description: 'Build complete and reviewed by QA AI.' }],
      open_questions: [],
      blockers: [],
      confidence: 'high',
      producer_run_log: `runs/${runId}/build-ai.log`,
      producer_cost_estimate_usd: costEst.usd
    };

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
      tokens_in:  usage.input_tokens  || 0,
      tokens_out: usage.output_tokens || 0
    }
  };
}

function extractSignal(text, action) {
  let depth = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = text.slice(start, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          if (parsed.action === action) return parsed;
        } catch { /* keep scanning */ }
        start = -1;
      }
    }
  }
  return {};
}

function costUsd({ tokens_in, tokens_out }) {
  return (tokens_in / 1_000_000) * PRICE_IN_PER_M + (tokens_out / 1_000_000) * PRICE_OUT_PER_M;
}

function accumulate(total, delta) {
  total.tokens_in  += delta.tokens_in  || 0;
  total.tokens_out += delta.tokens_out || 0;
}

module.exports = { runBuildAI, sendAndExtractBuild };
