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

module.exports = { sha256File, pinSourceFiles, validateEnvelope, writeHandover, buildOutPath, readAndValidateHandover };
