const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildQAReport } = require('./qa-report');
const { extractSignal, SignalParseError, SignalNotFoundError } = require('./signal-extractor');
const { SIGNALS, hasSignal } = require('../schemas/signals');
const { readDelta, writeCheckpoint } = require('./qa-staging-cursor');
const { costUsd } = require('../config/pricing');
const { validateChatInterface } = require('../adapters/chat-interface');

async function runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath, workDir }) {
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

  const basePrompt = [
    'You are QA AI -- an independent skeptical reviewer.',
    '',
    'Staging list delta (items since last checkpoint):',
    ...delta,
    '',
    buildHandoverContent ? 'Build handover:\n' + buildHandoverContent : 'No build handover provided.',
    '',
    'Review the delta against requirements and the build state.',
    'Emit the appropriate signal based on your review.'
  ].join('\n');

  const totalUsage = { model: chat.modelName, tokens_in: 0, tokens_out: 0 };

  const firstText = await sendAndAccumulate(chat, basePrompt, totalUsage);
  const first = parseSignal(firstText, totalUsage);

  if (!first.signalAction) {
    return { reportFilePath: null, status: 'UNRECOGNIZED_SIGNAL', envelopeStatus: null, costEstimate: first.costEst };
  }
  if (first.signalAction === 'ERROR') {
    return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: first.costEst };
  }

  if (first.signalAction === SIGNALS.QA_AI.FIX) {
    const validFiles = first.signal.files &&
      first.signal.files.length > 0 &&
      first.signal.files.every(f => f.path && typeof f.content === 'string');

    if (!workDir || !validFiles) {
      return writeReturnedHandover({
        handoverProducer, vaultRoot, projectSlug, runId, costEst: first.costEst,
        blockers: ['qa-fix requested but no workDir or no valid files provided'],
        summary: first.signal.summary || ''
      });
    }

    try {
      for (const file of first.signal.files) {
        const dest = path.join(workDir, file.path);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, file.content, 'utf8');
      }
    } catch (writeErr) {
      return writeReturnedHandover({
        handoverProducer, vaultRoot, projectSlug, runId, costEst: first.costEst,
        blockers: ['qa-fix file write failed: ' + writeErr.message],
        summary: first.signal.summary || ''
      });
    }

    const fixedPaths = first.signal.files.map(f => f.path).join(', ');
    const secondPrompt = [
      'The following files were generated: ' + fixedPaths,
      'Re-review the build. Emit qa-approved if all issues are resolved, or qa-block if issues remain.'
    ].join('\n');

    const secondText = await sendAndAccumulate(chat, secondPrompt, totalUsage);
    const second = parseSignal(secondText, totalUsage);

    if (!second.signalAction || second.signalAction === 'ERROR') {
      return {
        reportFilePath: null,
        status: second.signalAction === 'ERROR' ? 'ERROR' : 'UNRECOGNIZED_SIGNAL',
        envelopeStatus: null,
        costEstimate: second.costEst
      };
    }

    if (second.signalAction === SIGNALS.QA_AI.APPROVED) {
      return writeApprovedHandover({
        handoverProducer, vaultRoot, projectSlug, runId,
        signal: second.signal, costEst: second.costEst, buildHandoverPath
      });
    }

    return writeReturnedHandover({
      handoverProducer, vaultRoot, projectSlug, runId,
      costEst: second.costEst,
      blockers: second.signal.blockers || [],
      summary: second.signal.summary || ''
    });
  }

  if (first.signalAction === SIGNALS.QA_AI.APPROVED) {
    return writeApprovedHandover({
      handoverProducer, vaultRoot, projectSlug, runId,
      signal: first.signal, costEst: first.costEst, buildHandoverPath
    });
  }

  if (first.signalAction === SIGNALS.QA_AI.BLOCK) {
    return writeReturnedHandover({
      handoverProducer, vaultRoot, projectSlug, runId, costEst: first.costEst,
      blockers: first.signal.blockers || [],
      summary: first.signal.summary || ''
    });
  }

  // QUESTIONS
  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'input-ai', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'input-ai',
    status: 'RETURNED',
    acceptanceCriteria: [{ id: 'AC-05-00', description: 'Input AI answers QA questions.' }],
    openQuestions: first.signal.questions || [],
    confidence: 'low',
    costEstimateUsd: costUsd('openai', totalUsage)
  });
  const reportFilePath = handoverProducer.writeHandover({ envelope, body: first.signal.summary || '', outPath });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: first.costEst };
}

async function sendAndAccumulate(chat, prompt, totalUsage) {
  const result = await chat.sendMessage(prompt);
  const resp = result.response;
  const text = resp.text();
  const rawUsage = resp.usage || {};
  totalUsage.tokens_in  += rawUsage.input_tokens  || 0;
  totalUsage.tokens_out += rawUsage.output_tokens || 0;
  return text;
}

function parseSignal(text, totalUsage) {
  const costEst = { provider: 'openai', tier: 'standard', ...totalUsage, raw: {} };

  let signalAction;
  if (hasSignal(text, SIGNALS.QA_AI.APPROVED))       signalAction = SIGNALS.QA_AI.APPROVED;
  else if (hasSignal(text, SIGNALS.QA_AI.BLOCK))      signalAction = SIGNALS.QA_AI.BLOCK;
  else if (hasSignal(text, SIGNALS.QA_AI.QUESTIONS))  signalAction = SIGNALS.QA_AI.QUESTIONS;
  else if (hasSignal(text, SIGNALS.QA_AI.FIX))        signalAction = SIGNALS.QA_AI.FIX;
  else return { signalAction: null, signal: null, costEst };

  let signal;
  try {
    signal = extractSignal(text, signalAction);
  } catch (err) {
    if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
      return { signalAction: 'ERROR', signal: null, costEst };
    }
    throw err;
  }
  return { signalAction, signal, costEst };
}

function writeApprovedHandover({ handoverProducer, vaultRoot, projectSlug, runId, signal, costEst, buildHandoverPath }) {
  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  const reportHtml = buildQAReport({
    runId, projectSlug, verdict: 'approved',
    findings: signal.findings || [],
    openIssues: signal.open_issues || [],
    buildReportRef: buildHandoverPath || null
  });
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, 'qa-report-' + runId + '.html');
  fs.writeFileSync(reportPath, reportHtml, 'utf8');
  const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'uat-create', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'uat-create',
    sourceFiles: [{ path: projectSlug + '/docs/qa-report-' + runId + '.html', sha256: reportSha }],
    acceptanceCriteria: [{ id: 'AC-05-01', description: 'QA approved; UAT Create may proceed.' }],
    costEstimateUsd: costUsd('openai', costEst)
  });
  const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };
}

function writeReturnedHandover({ handoverProducer, vaultRoot, projectSlug, runId, costEst, blockers, summary }) {
  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  const reportHtml = buildQAReport({
    runId, projectSlug, verdict: 'blocked',
    findings: blockers.map(b => ({ severity: 'error', description: b })),
    openIssues: [],
    buildReportRef: null
  });
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, 'qa-report-' + runId + '.html');
  fs.writeFileSync(reportPath, reportHtml, 'utf8');

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'build-ai', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'build-ai',
    status: 'RETURNED',
    acceptanceCriteria: [{ id: 'AC-05-00', description: 'Build AI resolves QA blockers.' }],
    blockers,
    confidence: 'low',
    costEstimateUsd: costUsd('openai', costEst)
  });
  const reportFilePath = handoverProducer.writeHandover({ envelope, body: summary, outPath });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
}

module.exports = { runQAAI };
