'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { appendEntry } = require('./staging-list');

async function runUATCreate({ qaHandoverPath, projectSlug, vaultRoot, handoverProducer, sorter, runId }) {
  const envelope = handoverProducer.readAndValidateHandover(qaHandoverPath);

  if (envelope.to_agent !== 'uat-create') {
    throw new Error(`Expected to_agent 'uat-create', got '${envelope.to_agent}'`);
  }
  if (envelope.status !== 'READY') {
    throw new Error(`Expected status 'READY', got '${envelope.status}'`);
  }

  const sourceFiles = envelope.source_files || [];
  const sourceFilePaths = sourceFiles.map(f => f.path);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let scopeNote, method, tooling = '';

  try {
    const rawScope = await ask('Confirm test scope (press Enter to accept all, or describe changes): ');
    scopeNote = rawScope.trim() || 'All tests (default)';

    while (true) {
      const rawMethod = await ask("UAT method -- enter 'manual' or 'automated': ");
      const m = rawMethod.trim().toLowerCase();
      if (m === 'manual' || m === 'automated') {
        method = m;
        break;
      }
    }

    if (method === 'automated') {
      while (true) {
        tooling = (await ask('Tooling (e.g., jest, pytest, playwright): ')).trim();
        if (tooling) break;
      }
    }
  } finally {
    rl.close();
  }

  const methodNote = method === 'manual'
    ? '## Manual Test Checklist\n\nExecute each step manually and check off.'
    : `## Automated Test Suite\n\nRun with: ${tooling} <scriptname>`;

  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `uat-report-${runId}.md`);

  const reportContent = `# UAT Report

**Run ID:** ${runId}
**Project:** ${projectSlug}
**Method:** ${method}${tooling ? ' (' + tooling + ')' : ''}
**Scope:** ${scopeNote}
**Generated:** ${new Date().toISOString()}

## Test Coverage

Source files reviewed:
${sourceFilePaths.map(p => '- ' + p).join('\n')}

## Execution Plan

${methodNote}

## Delivery

UAT package is ready for Owner review.
`;

  fs.writeFileSync(reportPath, reportContent, 'utf8');

  appendEntry(vaultRoot, projectSlug, 'uat-report: ' + reportPath);
  console.log(`\nUAT Package ready. Report: ${reportPath}\n`);

  const reportSha = crypto.createHash('sha256').update(fs.readFileSync(reportPath)).digest('hex');
  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'uat-create', 'owner', runId, '06');

  const handoverEnvelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-06-UAT-TO-OWNER-${runId}`,
    phase_id: '06',
    from_agent: 'uat-create',
    from_provider: 'local',
    to_agent: 'owner',
    to_provider: 'local',
    issued_at: new Date().toISOString(),
    status: 'READY',
    replaces: null,
    languages_declared: [],
    source_files: [{ path: `${projectSlug}/docs/uat-report-${runId}.md`, sha256: reportSha }],
    acceptance_criteria: [{ id: 'AC-06-01', description: 'UAT package delivered; Owner review pending.' }],
    open_questions: [],
    blockers: [],
    confidence: 'high',
    producer_run_log: `runs/${runId}/uat-create.log`,
    producer_cost_estimate_usd: 0
  };

  const writtenPath = handoverProducer.writeHandover({
    envelope: handoverEnvelope,
    body: 'UAT package ready for Owner review.',
    outPath
  });

  return {
    status: 'OK',
    reportFilePath: writtenPath,
    envelopeStatus: 'READY',
    costEstimate: {
      provider: 'local',
      tier: 'local',
      usd: 0,
      tokens_in: 0,
      tokens_out: 0,
      raw: {}
    }
  };
}

async function runOwnerUAT({ runId, projectSlug, vaultRoot, handoverProducer, envelopePath }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let verdict;
  let testIds, observed, expected, severity;

  try {
    while (true) {
      const raw = await ask('Enter PASS or FAIL: ');
      const v = raw.trim().toUpperCase();
      if (v === 'PASS' || v === 'FAIL') {
        verdict = v;
        break;
      }
    }

    if (verdict === 'FAIL') {
      // ADR-006: all four fields required; re-prompt until non-empty
      while (true) {
        testIds = (await ask('Failed test IDs (comma-separated): ')).trim();
        if (testIds) break;
      }
      while (true) {
        observed = (await ask('Observed behavior: ')).trim();
        if (observed) break;
      }
      while (true) {
        expected = (await ask('Expected behavior: ')).trim();
        if (expected) break;
      }
      while (true) {
        const raw = await ask('Severity (critical/major/minor): ');
        const s = raw.trim().toLowerCase();
        if (s === 'critical' || s === 'major' || s === 'minor') {
          severity = s;
          break;
        }
      }
    }
  } finally {
    rl.close();
  }

  if (verdict === 'PASS') {
    return { event: 'pass', failHandoverPath: null };
  }

  const body = `# UAT FAIL Report

**Run ID:** ${runId}
**Project:** ${projectSlug}

## Failure Details

**Failed Test IDs:** ${testIds}
**Observed:** ${observed}
**Expected:** ${expected}
**Severity:** ${severity}`;

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'uat-create', 'input-ai', runId, '06');

  const handoverEnvelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-06-UAT-FAIL-${runId}`,
    phase_id: '06',
    from_agent: 'uat-create',
    from_provider: 'local',
    to_agent: 'input-ai',
    to_provider: 'gemini',
    issued_at: new Date().toISOString(),
    status: 'RETURNED',
    replaces: null,
    languages_declared: [],
    source_files: [],
    acceptance_criteria: [{ id: 'AC-06-00', description: 'Input AI resolves UAT failures.' }],
    open_questions: [],
    blockers: [`UAT FAIL (${severity}): ${testIds}`],
    confidence: 'low',
    producer_run_log: `runs/${runId}/uat-create.log`,
    producer_cost_estimate_usd: 0
  };

  const writtenPath = handoverProducer.writeHandover({
    envelope: handoverEnvelope,
    body,
    outPath
  });

  return { event: 'fail', failHandoverPath: writtenPath };
}

module.exports = { runUATCreate, runOwnerUAT };
