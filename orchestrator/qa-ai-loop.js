const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildQAReport } = require('./qa-report');
const { extractSignal } = require('./signal-extractor');
const { readDelta, writeCheckpoint } = require('./staging-list');
const { costUsd } = require('../config/pricing');

const QA_APPROVED  = '"action":"qa-approved"';
const QA_BLOCK     = '"action":"qa-block"';
const QA_QUESTIONS = '"action":"qa-questions"';

async function runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath }) {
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
    'Respond with exactly one JSON signal:',
    '  {"action":"qa-approved","findings":[],"open_issues":[],"summary":""}',
    '  {"action":"qa-block","findings":[],"blockers":[],"summary":""}',
    '  {"action":"qa-questions","questions":[],"summary":""}'
  ].join('\n');

  const result = await chat.sendMessage(prompt);
  const resp = result.response;
  const text = resp.text();
  const rawUsage = resp.usage || {};
  const usage = { tokens_in: rawUsage.input_tokens || 0, tokens_out: rawUsage.output_tokens || 0 };
  const costEst = { provider: 'openai', tier: 'standard', usd: costUsd('openai', usage), ...usage, raw: {} };

  writeCheckpoint(vaultRoot, projectSlug, runId);

  if (text.includes(QA_APPROVED)) {
    const signal = extractSignal(text, 'qa-approved');
    const reportHtml = buildQAReport({
      runId,
      projectSlug,
      verdict: 'approved',
      findings: signal.findings || [],
      openIssues: signal.open_issues || [],
      buildReportRef: buildHandoverPath || null
    });
    const reportDir = path.join(vaultRoot, projectSlug, 'docs');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `qa-report-${runId}.html`);
    fs.writeFileSync(reportPath, reportHtml, 'utf8');
    const reportSha = crypto.createHash('sha256').update(reportHtml).digest('hex');

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'uat-create', runId, '05');
    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-05-QA-TO-UAT-${runId}`,
      phase_id: '05',
      from_agent: 'qa-ai',
      from_provider: 'openai',
      to_agent: 'uat-create',
      to_provider: 'gemini',
      issued_at: new Date().toISOString(),
      status: 'READY',
      replaces: null,
      languages_declared: [],
      source_files: [{ path: `${projectSlug}/docs/qa-report-${runId}.html`, sha256: reportSha }],
      acceptance_criteria: [{ id: 'AC-05-01', description: 'QA approved; UAT Create may proceed.' }],
      open_questions: [],
      blockers: [],
      confidence: 'high',
      producer_run_log: `runs/${runId}/qa-ai.log`,
      producer_cost_estimate_usd: costEst.usd
    };
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate: costEst };
  }

  if (text.includes(QA_BLOCK)) {
    const signal = extractSignal(text, 'qa-block');
    const reportHtml = buildQAReport({
      runId, projectSlug, verdict: 'blocked',
      findings: signal.findings || [],
      openIssues: [],
      buildReportRef: buildHandoverPath || null
    });
    const reportDir = path.join(vaultRoot, projectSlug, 'docs');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `qa-report-${runId}.html`);
    fs.writeFileSync(reportPath, reportHtml, 'utf8');

    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'build-ai', runId, '05');
    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-05-QA-TO-BUILD-${runId}`,
      phase_id: '05',
      from_agent: 'qa-ai',
      from_provider: 'openai',
      to_agent: 'build-ai',
      to_provider: 'claude-code',
      issued_at: new Date().toISOString(),
      status: 'RETURNED',
      replaces: null,
      languages_declared: [],
      source_files: [],
      acceptance_criteria: [{ id: 'AC-05-00', description: 'Build AI resolves QA blockers.' }],
      open_questions: [],
      blockers: signal.blockers || [],
      confidence: 'low',
      producer_run_log: `runs/${runId}/qa-ai.log`,
      producer_cost_estimate_usd: costEst.usd
    };
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  if (text.includes(QA_QUESTIONS)) {
    const signal = extractSignal(text, 'qa-questions');
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'input-ai', runId, '05');
    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-05-QA-TO-INPUT-${runId}`,
      phase_id: '05',
      from_agent: 'qa-ai',
      from_provider: 'openai',
      to_agent: 'input-ai',
      to_provider: 'gemini',
      issued_at: new Date().toISOString(),
      status: 'RETURNED',
      replaces: null,
      languages_declared: [],
      source_files: [],
      acceptance_criteria: [{ id: 'AC-05-00', description: 'Input AI answers QA questions.' }],
      open_questions: signal.questions || [],
      blockers: [],
      confidence: 'low',
      producer_run_log: `runs/${runId}/qa-ai.log`,
      producer_cost_estimate_usd: costEst.usd
    };
    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate: costEst };
  }

  writeCheckpoint(vaultRoot, projectSlug, `${runId}-unrecognized`);
  return { reportFilePath: null, status: 'UNRECOGNIZED_SIGNAL', envelopeStatus: null, costEstimate: costEst };
}

module.exports = { runQAAI };
