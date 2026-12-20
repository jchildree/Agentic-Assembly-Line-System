'use strict';

const fs = require('fs');
const path = require('path');
const { pickConfig, ConfigError } = require('../electron/config');

const OUT_PATH = path.join(__dirname, '..', 'build', 'config.json');

function serializeConfig(env) {
  return JSON.stringify(pickConfig(env, {}), null, 2) + '\n';
}

if (require.main === module) {
  try {
    fs.writeFileSync(OUT_PATH, serializeConfig(process.env), 'utf8');
    process.stdout.write('wrote ' + OUT_PATH + '\n');
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(err.message + '\n');
      process.exit(1);
    }
    throw err;
  }
}

module.exports = { serializeConfig };
