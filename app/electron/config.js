'use strict';

const fs = require('fs');

const DEFAULT_API_BASE_URL = 'https://api.greensidegaming.org';

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.code = 'CONFIG_INVALID';
  }
}

function assertSecureBaseUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new ConfigError('AAL_API_BASE_URL is not a valid URL'); }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new ConfigError('AAL_API_BASE_URL must use https (http is allowed only for localhost or 127.0.0.1)');
  }
  return value.replace(/\/+$/, '');
}

function pickConfig(env = {}, build = {}) {
  const pick = (envName, key) => {
    const fromEnv = typeof env[envName] === 'string' ? env[envName].trim() : '';
    if (fromEnv) return fromEnv;
    return build[key] == null ? '' : String(build[key]).trim();
  };
  const auth0Domain = pick('AUTH0_DOMAIN', 'auth0Domain');
  const auth0ClientId = pick('AUTH0_CLIENT_ID', 'auth0ClientId');
  const auth0Audience = pick('AUTH0_AUDIENCE', 'auth0Audience');
  const apiRaw = pick('AAL_API_BASE_URL', 'apiBaseUrl') || DEFAULT_API_BASE_URL;

  const missing = [];
  if (!auth0Domain) missing.push('AUTH0_DOMAIN');
  if (!auth0ClientId) missing.push('AUTH0_CLIENT_ID');
  if (!auth0Audience) missing.push('AUTH0_AUDIENCE');
  if (missing.length) {
    throw new ConfigError('Missing required configuration: ' + missing.join(', ') +
      '. Set these environment variables or ship build/config.json.');
  }
  return { auth0Domain, auth0ClientId, auth0Audience, apiBaseUrl: assertSecureBaseUrl(apiRaw) };
}

function readBuildConfig(configPath, readFile) {
  let raw;
  try {
    raw = readFile(configPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  try { return JSON.parse(raw); } catch { throw new ConfigError('build/config.json is not valid JSON'); }
}

function resolveAppConfig({ env = process.env, configPath, readFile = fs.readFileSync } = {}) {
  return pickConfig(env, readBuildConfig(configPath, readFile));
}

module.exports = { pickConfig, resolveAppConfig, ConfigError, DEFAULT_API_BASE_URL };
