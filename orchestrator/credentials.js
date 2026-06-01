const fs = require('fs');
const path = require('path');

const PROVIDER_KEYS = {
  'input-ai': 'GEMINI_API_KEY',
  'build-ai': 'ANTHROPIC_API_KEY',
  'qa-ai':    'OPENAI_API_KEY'
};

function injectCredential(agentId, envTarget) {
  const keyName = PROVIDER_KEYS[agentId];
  if (!keyName) throw new Error(`Unknown agent for credential: ${agentId}`);
  const value = process.env[keyName];
  if (!value) throw new Error(`Env var ${keyName} not set -- cannot start ${agentId}`);
  assertNoVaultPath(value, keyName);
  envTarget[keyName] = value;
  _auditCredentialUse(agentId, keyName);
}

function assertNoVaultPath(value, varName) {
  if (typeof value === 'string' && value.includes('vault')) {
    throw new Error(`Credential ${varName} must not reference vault path`);
  }
}

function _auditCredentialUse(agentId, keyName) {
  const logsDir = process.env.AAL_LOGS_DIR || 'logs';
  fs.mkdirSync(logsDir, { recursive: true });
  const entry = JSON.stringify({ at: new Date().toISOString(), agentId, key: keyName });
  fs.appendFileSync(path.join(logsDir, 'credential-use.jsonl'), entry + '\n');
}

module.exports = { injectCredential, assertNoVaultPath };
