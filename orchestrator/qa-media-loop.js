const fs = require('fs');
const path = require('path');
const { extractSignal, SignalParseError, SignalNotFoundError } = require('./signal-extractor');
const { SIGNALS, hasSignal } = require('../schemas/signals');
const { writeCheckpoint } = require('./qa-staging-cursor');
const { buildQAReport } = require('./qa-report');
const { costUsd } = require('../config/pricing');

// Terminal media path for QA AI: generate the requested image(s) and approve.
// Separate from runQAAI (code review) because media has no staging delta,
// no build handover, and a deterministic generate-then-approve flow.
async function runQAMedia({
  chat, generateImages, projectSlug, vaultRoot, handoverProducer, runId,
  productType, acceptanceCriteria = [], requestSummary = '', workDir, imageModel = 'gpt-image-2.5-sunburst'
}) {
  const totalUsage = { model: chat.modelName, tokens_in: 0, tokens_out: 0 };

  if (!workDir) {
    return returned({
      handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage,
      blockers: ['Image generation requested but no work directory was provided to QA AI.'],
      summary: requestSummary
    });
  }

  const criteriaText = acceptanceCriteria.map(ac => `- ${ac.description}`).join('\n');
  const prompt = [
    `Product type: ${productType}.`,
    'The requester wants the following image. This description is the primary source of truth -- base the generated prompt on it:',
    requestSummary || '(no description provided)',
    '',
    'Supporting acceptance criteria:',
    criteriaText || '(none provided)',
    '',
    'Build the image generation prompt to match the requested subject exactly. Do not substitute a different subject, style, or palette.',
    'Reply with exactly one JSON signal on its own line:',
    `{"action":"${SIGNALS.QA_AI.IMAGE}","prompt":"<a vivid, self-contained image generation prompt for the requested subject>","size":"1024x1024","n":1}`,
    'Set "n" to the number of distinct images requested (default 1). Choose "size" from 1024x1024, 1024x1536, or 1536x1024.'
  ].join('\n');

  const result = await chat.sendMessage(prompt);
  const resp = result.response;
  const text = resp.text();
  const usage = resp.usage || {};
  totalUsage.tokens_in += usage.input_tokens || 0;
  totalUsage.tokens_out += usage.output_tokens || 0;

  if (!hasSignal(text, SIGNALS.QA_AI.IMAGE)) {
    return returned({
      handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage,
      blockers: ['QA AI did not return a qa-image generation spec for the media request.'],
      summary: requestSummary
    });
  }

  let spec;
  try {
    spec = extractSignal(text, SIGNALS.QA_AI.IMAGE);
  } catch (err) {
    if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
      return returned({
        handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage,
        blockers: ['QA AI emitted a malformed qa-image signal.'],
        summary: requestSummary
      });
    }
    throw err;
  }

  const genPrompt = (spec.prompt || '').trim();
  if (!genPrompt) {
    return returned({
      handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage,
      blockers: ['QA AI qa-image signal had an empty prompt.'],
      summary: requestSummary
    });
  }

  const size = spec.size || '1024x1024';
  const n = Math.max(1, Math.min(parseInt(spec.n, 10) || 1, 10));

  let gen;
  try {
    gen = await generateImages({ model: imageModel, prompt: genPrompt, size, n });
  } catch (genErr) {
    return returned({
      handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage,
      blockers: ['Image generation failed: ' + genErr.message],
      summary: requestSummary
    });
  }

  const mediaDir = path.join(workDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const relPaths = [];
  gen.images.forEach((img, i) => {
    const fileName = `qa-${runId}-${i + 1}.${img.ext || 'png'}`;
    fs.writeFileSync(path.join(mediaDir, fileName), img.buffer);
    relPaths.push(path.join('media', fileName).replace(/\\/g, '/'));
  });

  const imageUsd = gen.costUsd || 0;
  const costEstimate = { provider: 'openai', tier: 'image', ...totalUsage, image_usd: imageUsd, raw: {} };

  const sourceFiles = handoverProducer.pinSourceFiles(relPaths, workDir);

  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportHtml = buildQAReport({
    runId, projectSlug, verdict: 'media',
    findings: [],
    openIssues: productType === 'gif'
      ? ['Animated GIF requested: the image API produces a single still frame, not animation.']
      : [],
    buildReportRef: null
  });
  fs.writeFileSync(path.join(reportDir, 'qa-report-' + runId + '.html'), reportHtml, 'utf8');

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'uat-create', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'uat-create',
    status: 'READY',
    productType,
    sourceFiles,
    acceptanceCriteria: [{ id: 'AC-05-01', description: 'QA AI generated the requested media; UAT Create may proceed.' }],
    costEstimateUsd: costUsd('openai', costEstimate)
  });
  const reportFilePath = handoverProducer.writeHandover({
    envelope,
    body: `Generated ${relPaths.length} image(s) from prompt: ${genPrompt}`,
    outPath
  });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'READY', costEstimate };
}

function returned({ handoverProducer, vaultRoot, projectSlug, runId, productType, totalUsage, blockers, summary }) {
  const costEstimate = { provider: 'openai', tier: 'image', ...totalUsage, image_usd: 0, raw: {} };
  const reportDir = path.join(vaultRoot, projectSlug, 'docs');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportHtml = buildQAReport({
    runId, projectSlug, verdict: 'blocked',
    findings: blockers.map(b => ({ severity: 'error', description: b })),
    openIssues: [], buildReportRef: null
  });
  fs.writeFileSync(path.join(reportDir, 'qa-report-' + runId + '.html'), reportHtml, 'utf8');

  const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'qa-ai', 'input-ai', runId, '05');
  const envelope = handoverProducer.buildEnvelope({
    runId, phaseId: '05', fromAgent: 'qa-ai', toAgent: 'input-ai',
    status: 'RETURNED',
    productType,
    acceptanceCriteria: [{ id: 'AC-05-00', description: 'Input AI resolves the media request blocker.' }],
    blockers,
    confidence: 'low',
    costEstimateUsd: costUsd('openai', costEstimate)
  });
  const reportFilePath = handoverProducer.writeHandover({ envelope, body: summary || '', outPath });
  writeCheckpoint(vaultRoot, projectSlug, runId);
  return { reportFilePath, status: 'OK', envelopeStatus: 'RETURNED', costEstimate };
}

module.exports = { runQAMedia };
