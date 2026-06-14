const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildQAReport } = require('./qa-report');
const { extractSignal } = require('./signal-extractor');
const { SIGNALS } = require('../schemas/signals');
const { readDelta, writeCheckpoint } = require('./staging-list');
const { costUsd } = require('../config/pricing');
const { validateChatInterface } = require('../adapters/chat-interface');

async function runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath }) {
  validateChatInterface(chat);
  const delta = readDelta(vaultRoot, projectSlug);

  if (delta.length === 0) {
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { status: 'NO-OP', envelopeStatus: null, costEstimate: null, reportFilePath: null };
  }

  let buildHandoverContent = '';
  if (buildHandoverPath && fs.existsSync(buildHandoverPath)) {
    buildHandoverContent = fs.readFileSync(buildHandoverPath, 'utf8');
  }

  const prompt = [
    'You are QA AI -- an independent skeptical reviewer.',
    '',
    'Staging list delta (items since last checkpoint):',
    ...delta,
    '',
    buildHandoverContent ? `Build handover:\n${buildHandoverContent}` : 'No build handover provided.',
    '',
    'Review the delta against requirements and the build state.',
    'Emit the appropriate signal based on your review.'
  ].join('\n');

  const result = await chat.sendMessage(prompt);
  const resp = result.response;
  const text = resp.text();
  const rawUsage = resp.usage || {};
  const usage = { tokens_in: rawUsage.input_tokens || 0, tokens_out: rawUsage.output_tokens || 0 };
  const costEst = { provider: 'openai', tier: 'standard', ...usage, raw: {} };

  const approvedSignal  = extractSignal(text, SIGNALS.QA_AI.APPROVED);
  const blockSignal     = extractSignal(text, SIGNALS.QA_AI.BLOCK);
  const questionsSignal = extractSignal(text, SIGNALS.QA_AI.QUESTIONS);

  const reportDir = path.join(vaultRoot, projectSlug, 'docs');

  if (approvedSignal.action === 'qa-approved') {
    const reportHtml = buildQAReport({
      runId, projectSlug, verdict: 'approved',
      findings: approvedSignal.findings || [],
      openIssues: approvedSignal.open_issues || [],
      buildReportRef: buildHandoverPath || null
    });
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `qa-report-${runId}.html`);
    fs.writeFileSync(reportPath, reportHtml, 'utf8');
    const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'uat-create', runId, '05');
    const envelope = handoverProducer.buildEnvelope({
      runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'uat-create',
      sourceFiles: [{ path: `${projectSlug}/docs/qa-report-${runId}.html`, sha256: reportSha }],
      acceptanceCriteria: [{ id: 'AC-05-01', description: 'QA approved; UAT Create may proceed.' }],
      costEstimateUsd: costUsd('openai', usage)
    });
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: approvedSignal.summary || '', outPath });
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };
  }

  if (blockSignal.action === 'qa-block') {
    const reportHtml = buildQAReport({
      runId, projectSlug, verdict: 'blocked',
      findings: blockSignal.findings || [],
      openIssues: blockSignal.open_issues || [],
      buildReportRef: buildHandoverPath || null
    });
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `qa-report-${runId}.html`);
    fs.writeFileSync(reportPath, reportHtml, 'utf8');

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'build-ai', runId, '05');
    const envelope = handoverProducer.buildEnvelope({
      runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'build-ai',
      status: 'RETURNED',
      acceptanceCriteria: [{ id: 'AC-05-00', description: 'Build AI resolves QA blockers.' }],
      blockers: blockSignal.blockers || [],
      confidence: 'low',
      costEstimateUsd: costUsd('openai', usage)
    });
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: blockSignal.summary || '', outPath });
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  if (questionsSignal.action === 'qa-questions') {
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'input-ai', runId, '05');
    const envelope = handoverProducer.buildEnvelope({
      runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'input-ai',
      status: 'RETURNED',
      acceptanceCriteria: [{ id: 'AC-05-00', description: 'Input AI answers QA questions.' }],
      openQuestions: questionsSignal.questions || [],
      confidence: 'low',
      costEstimateUsd: costUsd('openai', usage)
    });
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: questionsSignal.summary || '', outPath });
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  return { reportFilePath: null, status: 'UNRECOGNIZED_SIGNAL', envelopeStatus: null, costEstimate: costEst };
}

module.exports = { runQAAI };
