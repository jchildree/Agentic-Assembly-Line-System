const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildQAReport } = require('./qa-report');
const { extractSignal, SignalParseError, SignalNotFoundError } = require('./signal-extractor');
const { SIGNALS, detector } = require('../schemas/signals');
const { readDelta, writeCheckpoint } = require('./qa-staging-cursor');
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

  let signal;
  let signalAction;

  if (text.includes(detector(SIGNALS.QA_AI.APPROVED))) {
    signalAction = SIGNALS.QA_AI.APPROVED;
  } else if (text.includes(detector(SIGNALS.QA_AI.BLOCK))) {
    signalAction = SIGNALS.QA_AI.BLOCK;
  } else if (text.includes(detector(SIGNALS.QA_AI.QUESTIONS))) {
    signalAction = SIGNALS.QA_AI.QUESTIONS;
  } else {
    return { reportFilePath: null, status: 'UNRECOGNIZED_SIGNAL', envelopeStatus: null, costEstimate: costEst };
  }

  try {
    signal = extractSignal(text, signalAction);
  } catch (err) {
    if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
      return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: costEst };
    }
    throw err;
  }

  const reportDir = path.join(vaultRoot, projectSlug, 'docs');

  if (signalAction === SIGNALS.QA_AI.APPROVED) {
    const reportHtml = buildQAReport({
      runId, projectSlug, verdict: 'approved',
      findings: signal.findings || [],
      openIssues: signal.open_issues || [],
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
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };
  }

  if (signalAction === SIGNALS.QA_AI.BLOCK) {
    const reportHtml = buildQAReport({
      runId, projectSlug, verdict: 'blocked',
      findings: signal.findings || [],
      openIssues: signal.open_issues || [],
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
      blockers: signal.blockers || [],
      confidence: 'low',
      costEstimateUsd: costUsd('openai', usage)
    });
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    writeCheckpoint(vaultRoot, projectSlug, runId);
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  // signalAction === SIGNALS.QA_AI.QUESTIONS
  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'input-ai', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'input-ai',
    status: 'RETURNED',
    acceptanceCriteria: [{ id: 'AC-05-00', description: 'Input AI answers QA questions.' }],
    openQuestions: signal.questions || [],
    confidence: 'low',
    costEstimateUsd: costUsd('openai', usage)
  });
  const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
}

module.exports = { runQAAI };
