'use strict';

const PINNED_PACKAGES = [
  '@anthropic-ai/sdk',
  '@google/generative-ai',
  'openai'
];

function checkPins(deps) {
  const violations = [];
  for (const name of PINNED_PACKAGES) {
    const version = deps[name];
    if (!version) {
      violations.push(`${name}: not found in dependencies`);
    } else if (version.startsWith('^') || version.startsWith('~')) {
      violations.push(`${name}: "${version}" uses floating range (^ or ~)`);
    }
  }
  return violations;
}

if (require.main === module) {
  const pkg = require('../package.json');
  const violations = checkPins(pkg.dependencies || {});
  if (violations.length > 0) {
    for (const v of violations) process.stderr.write(`pin-check FAIL: ${v}\n`);
    process.exit(1);
  }
  process.stdout.write('pin-check OK: all provider SDK packages are exactly pinned\n');
}

module.exports = { checkPins };
