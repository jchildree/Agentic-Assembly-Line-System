const readline = require('readline');
const fs = require('fs');
const path = require('path');

const COMPLETION_SIGNAL = '"action":"handover"';
const COMPRESS_EVERY = 10;

// Gemini-1.5-Flash pricing (USD per 1M tokens, as of 2026).
// Kept here -- not in ADR -- because pricing changes independently of decisions.
const PRICE_IN_PER_M  = 0.075;
const PRICE_OUT_PER_M = 0.30;

async function runInputAI({ chat, projectSlug, vaultRoot, handoverProducer, sorter, runId, priorHandover }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise(resolve => rl.question(q, resolve));

  let turnCount = 0;
  let totalUsage = { tokens_in: 0, tokens_out: 0 };
  let allSources = [];

  try {
    const startMessage = priorHandover
      ? `QA has returned this handover file: ${priorHandover}\nRead the QA questions or update requests and respond to them.`
      : `Begin requirements gathering for project "${projectSlug}". Introduce yourself and ask for the project overview.`;

    let { text: response, usage, sources } = await sendAndExtract(chat, startMessage);
    accumulate(totalUsage, usage);
    allSources.push(...sources);
    turnCount++;

    while (!response.includes(COMPLETION_SIGNAL)) {
      console.log(`\nInput AI: ${response}\n`);

      if (turnCount > 0 && turnCount % COMPRESS_EVERY === 0) {
        const { text: summary, usage: cu } = await sendAndExtract(
          chat,
          'Summarize all requirements gathered so far in a structured format. This summary replaces raw history.'
        );
        accumulate(totalUsage, cu);
        console.log(`[Context compressed at turn ${turnCount}]`);
      }

      const userInput = await ask('You: ');
      if (!userInput.trim()) continue;

      const { text: next, usage: u, sources: s } = await sendAndExtract(chat, userInput);
      accumulate(totalUsage, u);
      allSources.push(...s);
      response = next;
      turnCount++;
    }

    const signal = extractSignal(response);
    const outPath = handoverProducer.buildOutPath(vaultRoot, projectSlug, 'input-ai', 'build-ai', runId);
    const webSources = dedupeWebSources(allSources);

    const declaredLanguages = signal.languages || [];
    const permitted = loadPermittedLanguages(vaultRoot, projectSlug);
    const outOfScope = checkCeiling(declaredLanguages, permitted);
    const isBlocked = outOfScope && outOfScope.length > 0;

    const envelope = {
      schema_version: '1.0',
      run_id: runId,
      handover_id: `PHASE-03-INPUT-TO-BUILD-${runId}`,
      phase_id: '03',
      from_agent: 'input-ai',
      from_provider: 'gemini',
      to_agent: 'build-ai',
      to_provider: 'claude-code',
      issued_at: new Date().toISOString(),
      status: isBlocked ? 'BLOCKED' : 'READY',
      replaces: null,
      languages_declared: declaredLanguages,
      source_files: [],
      acceptance_criteria: [{ id: 'AC-03-01', description: 'All requirements gathered and validated by Input AI.' }],
      open_questions: [],
      blockers: isBlocked ? outOfScope.map(l => `Language out of scope: ${l} (not in permitted_languages)`) : [],
      confidence: isBlocked ? 'low' : 'high',
      producer_run_log: `runs/${runId}/input-ai.log`,
      producer_cost_estimate_usd: costUsd(totalUsage),
      ...(webSources.length > 0 ? { web_sources: webSources } : {})
    };

    const reportFilePath = handoverProducer.writeHandover({ envelope, body: signal.summary || '', outPath });

    return {
      reportFilePath,
      status: 'OK',
      envelopeStatus: 'READY',
      costEstimate: { provider: 'gemini', usd: costUsd(totalUsage), ...totalUsage, raw: {} }
    };

  } finally {
    rl.close();
  }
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

function extractSignal(text) {
  let depth = 0;
  let start = -1;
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
          if (parsed.action === 'handover') return parsed;
        } catch { /* not valid JSON, keep scanning */ }
        start = -1;
      }
    }
  }
  return { languages: [], summary: '' };
}

function costUsd({ tokens_in, tokens_out }) {
  return (tokens_in / 1_000_000) * PRICE_IN_PER_M + (tokens_out / 1_000_000) * PRICE_OUT_PER_M;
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

module.exports = { runInputAI, sendAndExtract, costUsd };
