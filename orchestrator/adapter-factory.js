'use strict';

const { createStub } = require('../adapters/stub');

const ADAPTER_KEYS = ['input-ai', 'build-ai', 'qa-ai', 'uat-create'];

const REQUIRED_ENV = {
  'input-ai': 'GEMINI_API_KEY',
  'build-ai': 'ANTHROPIC_API_KEY',
  'qa-ai': 'OPENAI_API_KEY',
};

const REAL_ADAPTER = {
  'input-ai': () => require('../adapters/gemini'),
  'build-ai': () => require('../adapters/claude-code'),
  'qa-ai': () => require('../adapters/qa-ai'),
  'uat-create': () => require('../adapters/uat-create'),
};

function createAdapters(env = process.env, overrides = {}) {
  const stubMode = env.AAL_ADAPTERS === 'stub';

  if (!stubMode) {
    const missing = Object.keys(REQUIRED_ENV).filter(
      key => !overrides[key] && !env[REQUIRED_ENV[key]]
    );
    if (missing.length > 0) {
      throw new Error(
        'createAdapters: missing ' +
          missing.map(key => REQUIRED_ENV[key] + ' (for ' + key + ')').join(', ')
      );
    }
  }

  const adapters = {};
  for (const key of ADAPTER_KEYS) {
    if (overrides[key]) adapters[key] = overrides[key];
    else adapters[key] = stubMode ? createStub() : REAL_ADAPTER[key]();
  }
  return adapters;
}

module.exports = { createAdapters, ADAPTER_KEYS };
