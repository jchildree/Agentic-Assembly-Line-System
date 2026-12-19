const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const matter = require('gray-matter');
const { checkWritePermitted, recordWrite, recordViolation } = require('../hooks/vault-acl');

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

  const agentId = process.env.AAL_AGENT_ID || 'unknown';
  const vaultRoot = process.env.AAL_VAULT_ROOT || './vault';
  const relativePath = path.relative(vaultRoot, outPath).replace(/\\/g, '/');
  if (!relativePath.startsWith('..') && !path.isAbsolute(relativePath)) {
    const aclResult = checkWritePermitted(agentId, relativePath);
    if (!aclResult.allowed) {
      recordViolation(agentId, relativePath, aclResult.reason);
      throw new Error('ACL denied: agent \'' + agentId + '\' cannot write \'' + relativePath + '\': ' + aclResult.reason);
    }
  }

  const content = matter.stringify(body || '', envelope);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, content, 'utf8');

  const sha = crypto.createHash('sha256').update(content).digest('hex');
  if (!relativePath.startsWith('..') && !path.isAbsolute(relativePath)) recordWrite(agentId, relativePath, sha);

  return outPath;
}

const AGENT_LABEL = { 'input-ai': 'INPUT', 'build-ai': 'BUILD', 'qa-ai': 'QA', 'uat-create': 'UAT', 'orchestrator': 'ORCH' };

function fmtPhase(phaseId) { return String(phaseId).padStart(2, '0'); }
function fmtAgent(agent)   { return AGENT_LABEL[agent] || agent.toUpperCase(); }

function buildOutPath(vaultRoot, projectSlug, fromAgent, toAgent, _runId, phaseId = '03') {
  const ts   = new Date().toISOString().replace(/:/g, '-').replace(/\..+$/, 'Z');
  const filename = `PHASE-${fmtPhase(phaseId)}-${fmtAgent(fromAgent)}-TO-${fmtAgent(toAgent)}-${ts}.md`;
  return path.join(vaultRoot, projectSlug, 'handover', filename);
}

function readAndValidateHandover(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const { data } = matter(raw);
  validateEnvelope(data);
  return data;
}

function readHandoverBody(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return matter(raw).content.trim();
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
  productType,
  languages = [],
  sourceFiles = [],
  acceptanceCriteria,
  openQuestions = [],
  blockers = [],
  confidence = 'high',
  costEstimateUsd = 0,
  webSources
}) {
  const phase = fmtPhase(phaseId);
  const envelope = {
    schema_version: '1.0',
    run_id: runId,
    handover_id: `PHASE-${phase}-${fmtAgent(fromAgent)}-TO-${fmtAgent(toAgent)}-${runId}`,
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
  if (productType) envelope.product_type = productType;
  if (webSources && webSources.length > 0) envelope.web_sources = webSources;
  return envelope;
}

module.exports = { sha256File, pinSourceFiles, validateEnvelope, writeHandover, buildOutPath, readAndValidateHandover, readHandoverBody, buildEnvelope };
