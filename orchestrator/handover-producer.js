const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const matter = require('gray-matter');

const schema = require('../schemas/handover.schema.json');
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function pinSourceFiles(relativePaths, vaultRoot) {
  return relativePaths.map(p => ({
    path: p,
    sha256: sha256File(path.join(vaultRoot, p))
  }));
}

function validateEnvelope(data) {
  const ok = validate(data);
  if (!ok) throw new Error(`Invalid handover envelope: ${ajv.errorsText(validate.errors)}`);
}

function writeHandover({ envelope, body, outPath }) {
  validateEnvelope(envelope);
  const content = matter.stringify(body || '', envelope);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, content, 'utf8');
  return outPath;
}

const AGENT_LABEL = { 'input-ai': 'INPUT', 'build-ai': 'BUILD', 'qa-ai': 'QA', 'uat-create': 'UAT', 'orchestrator': 'ORCH' };

function buildOutPath(vaultRoot, projectSlug, fromAgent, toAgent, _runId, phaseId = '03') {
  const ts   = new Date().toISOString().replace(/:/g, '-').replace(/\..+$/, 'Z');
  const from = AGENT_LABEL[fromAgent] || fromAgent.toUpperCase();
  const to   = AGENT_LABEL[toAgent]   || toAgent.toUpperCase();
  const phase = String(phaseId).padStart(2, '0');
  const filename = `PHASE-${phase}-${from}-TO-${to}-${ts}.md`;
  return path.join(vaultRoot, projectSlug, 'handover', filename);
}

function readAndValidateHandover(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const { data } = matter(raw);
  validateEnvelope(data);
  return data;
}

const PROVIDERS = {
  'input-ai':   'gemini',
  'build-ai':   'claude-code',
  'qa-ai':      'openai',
  'uat-create': 'local',
  'owner':      'local'
};

function buildEnvelope({
  runId, phaseId, fromAgent, toAgent,
  status = 'READY',
  languages = [],
  sourceFiles = [],
  acceptanceCriteria,
  openQuestions = [],
  blockers = [],
  confidence = 'high',
  costEstimateUsd = 0,
  webSources
}) {
  const phase = String(phaseId).padStart(2, '0');
  const fromLabel = AGENT_LABEL[fromAgent] || fromAgent.toUpperCase();
  const toLabel   = AGENT_LABEL[toAgent]   || toAgent.toUpperCase();
  const envelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-${phase}-${fromLabel}-TO-${toLabel}-${runId}`,
    phase_id: phase,
    from_agent: fromAgent,
    from_provider: PROVIDERS[fromAgent] || 'unknown',
    to_agent: toAgent,
    to_provider: PROVIDERS[toAgent] || 'unknown',
    issued_at: new Date().toISOString(),
    status,
    replaces: null,
    languages_declared: languages,
    source_files: sourceFiles,
    acceptance_criteria: acceptanceCriteria || [{ id: `AC-${phase}-01`, description: 'Handover accepted.' }],
    open_questions: openQuestions,
    blockers,
    confidence,
    producer_run_log: `runs/${runId}/${fromAgent}.log`,
    producer_cost_estimate_usd: costEstimateUsd
  };
  if (webSources && webSources.length > 0) envelope.web_sources = webSources;
  return envelope;
}

module.exports = { sha256File, pinSourceFiles, validateEnvelope, writeHandover, buildOutPath, readAndValidateHandover, buildEnvelope };
