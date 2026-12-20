const readline = require('readline');
const fs = require('fs');
const path = require('path');
const { extractSignal, SignalParseError, SignalNotFoundError } = require('./signal-extractor');
const { SIGNALS, hasSignal } = require('../schemas/signals');
const { costUsd } = require('../config/pricing');
const { appendEntry } = require('./artifact-log');
const { validateChatInterface } = require('../adapters/chat-interface');
const COMPRESS_EVERY = 10;

async function runInputAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, priorHandover, workDir }) {
  validateChatInterface(chat);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let turnCount = 0;
  let totalUsage = { model: chat.modelName, tokens_in: 0, tokens_out: 0 };
  let allSources = [];

  try {
    let priorHandoverContent = '';
    if (priorHandover && fs.existsSync(priorHandover)) {
      priorHandoverContent = fs.readFileSync(priorHandover, 'utf8');
    }
    const workDirLine = workDir ? '\n\nProject files are located at: ' + workDir : '';

    let contextFiles = '';
    if (workDir && !priorHandoverContent) {
      const candidates = ['README.md', 'CLAUDE.md'];
      for (const name of candidates) {
        const p = path.join(workDir, name);
        if (fs.existsSync(p)) {
          const content = fs.readFileSync(p, 'utf8');
          contextFiles += '\n\n--- ' + name + ' ---\n' + content;
        }
      }
    }

    const startMessage = priorHandoverContent
      ? buildReturnMessage(priorHandover, priorHandoverContent, handoverProducer) + workDirLine
      : 'Begin requirements gathering for project "' + projectSlug + '".' + workDirLine + contextFiles + ' Introduce yourself and ask for the project overview.';

    let { text: response, usage, sources } = await sendAndExtract(chat, startMessage);
    accumulate(totalUsage, usage);
    allSources.push(...sources);
    turnCount++;

    while (!hasSignal(response, SIGNALS.INPUT_AI.HANDOVER)) {
      console.log(`\nInput AI: ${response}\n`);

      if (turnCount > 0 && turnCount % COMPRESS_EVERY === 0) {
        const { text: summary, usage: cu } = await sendAndExtract(
          chat,
          'Summarize all requirements gathered so far in a structured format. This summary replaces raw history.'
        );
        accumulate(totalUsage, cu);
        if (typeof chat.compress === 'function') {
          chat.compress(summary);
          console.log('[Context compressed at turn ' + turnCount + ']');
        }
      }

      const userInput = await ask('You: ');
      if (!userInput.trim()) continue;

      const { text: next, usage: u, sources: s } = await sendAndExtract(chat, userInput);
      accumulate(totalUsage, u);
      allSources.push(...s);
      response = next;
      turnCount++;
    }

    let signal;
    try {
      signal = extractSignal(response, SIGNALS.INPUT_AI.HANDOVER);
    } catch (err) {
      if (err instanceof SignalParseError || err instanceof SignalNotFoundError) {
        return { reportFilePath: null, status: 'ERROR', envelopeStatus: null, costEstimate: null };
      }
      throw err;
    }
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'input-ai', 'build-ai', runId);
    const webSources = dedupeWebSources(allSources);

    const productType = signal.product_type || 'software';
    const declaredLanguages = signal.languages || [];
    const permitted = loadPermittedLanguages(vaultRoot, projectSlug);
    const outOfScope = productType === 'software' ? checkCeiling(declaredLanguages, permitted) : null;
    const isBlocked = outOfScope && outOfScope.length > 0;

    const envelope = handoverProducer.buildEnvelope({
      runId, phaseId: '03', fromAgent: 'input-ai', toAgent: 'build-ai',
      status: isBlocked ? 'BLOCKED' : 'READY',
      productType,
      languages: declaredLanguages,
      acceptanceCriteria: [{ id: 'AC-03-01', description: 'All requirements gathered and validated by Input AI.' }],
      blockers: isBlocked ? outOfScope.map(l => `Language out of scope: ${l} (not in permitted_languages)`) : [],
      confidence: isBlocked ? 'low' : 'high',
      costEstimateUsd: costUsd('gemini', totalUsage),
      webSources: webSources.length > 0 ? webSources : undefined
    });

    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });
    appendEntry(vaultRoot, projectSlug, `input-handover: ${reportFilePath}`);

    return {
      reportFilePath,
      status: 'OK',
      envelopeStatus: 'READY',
      costEstimate: { provider: 'gemini', tier: 'lite', ...totalUsage, raw: {} }
    };

  } finally {
    rl.close();
  }
}

function formatList(items) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map(i => (typeof i === 'string' ? i : (i && (i.text || i.description)) || JSON.stringify(i)))
    .filter(Boolean)
    .map(s => '- ' + s)
    .join('\n');
}

function buildReturnMessage(priorHandover, rawContent, handoverProducer) {
  let envelope = null;
  try {
    if (priorHandover && handoverProducer && typeof handoverProducer.readAndValidateHandover === 'function') {
      envelope = handoverProducer.readAndValidateHandover(priorHandover);
    }
  } catch {
    envelope = null;
  }

  const from = envelope && envelope.from_agent;
  const details = envelope
    ? [formatList(envelope.open_questions), formatList(envelope.blockers)].filter(Boolean).join('\n')
    : '';
  const full = [details, rawContent].filter(Boolean).join('\n\n');

  if (from === 'build-ai') {
    return 'Build AI returned these blocking questions/blockers and needs your answers before it can continue. '
      + 'The full findings are included below -- do NOT ask the owner what they were, read them here:\n\n'
      + full
      + '\n\nSummarize the blockers for the owner, get their answers, then I will relay them back to Build AI.';
  }
  if (from === 'qa-ai') {
    return 'QA AI reviewed the build and is returning its findings to you. '
      + 'The full findings are included below -- do NOT ask the owner what they were, read them here:\n\n'
      + full
      + '\n\nSummarize the QA findings for the owner, get any answers needed to resolve them, then I will relay them onward.';
  }
  return 'A downstream agent returned this handover. The full details are below -- '
    + 'do NOT ask the owner what they were, read them here:\n\n'
    + rawContent
    + '\n\nSummarize them for the owner and respond to the questions or update requests.';
}

async function sendAndExtract(chat, message) {
  const result = await chat.sendMessage(message);
  const resp = result.response;
  const text = resp.text();
  const meta = resp.usageMetadata || {};
  const usage = {
    tokens_in:  meta.promptTokenCount    || 0,
    tokens_out: meta.candidatesTokenCount || 0
  };
  const candidates = resp.candidates || [];
  const chunks = candidates[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources = chunks
    .filter(c => c.web)
    .map(c => ({ url: c.web.uri, tier: 2, confidence: 'medium' }));
  return { text, usage, sources };
}

function accumulate(total, delta) {
  total.tokens_in  += delta.tokens_in  || 0;
  total.tokens_out += delta.tokens_out || 0;
}

function dedupeWebSources(sources) {
  const seen = new Set();
  return sources.filter(s => {
    if (seen.has(s.url)) return false;
    seen.add(s.url);
    return true;
  });
}

function loadPermittedLanguages(vaultRoot, projectSlug) {
  const yamlPath = path.join(vaultRoot, projectSlug, 'project.yaml');
  if (!fs.existsSync(yamlPath)) return null;
  try {
    const yaml = require('js-yaml');
    const data = yaml.load(fs.readFileSync(yamlPath, 'utf8')) || {};
    const permitted = data.permitted_languages;
    if (!Array.isArray(permitted) || permitted.length === 0) return null;
    return permitted.map(l => l.toLowerCase());
  } catch { return null; }
}

function checkCeiling(declared, permitted) {
  if (!permitted) return null;
  return declared.filter(l => !permitted.includes(l.toLowerCase()));
}

module.exports = { runInputAI, sendAndExtract };
