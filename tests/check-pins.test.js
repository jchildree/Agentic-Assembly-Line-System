'use strict';

const { checkPins } = require('../scripts/check-pins');

const ALL_PINNED = {
  '@anthropic-ai/sdk': '0.100.0',
  '@google/generative-ai': '0.24.0',
  'openai': '4.77.0'
};

test('returns no violations when all three packages are exactly pinned', () => {
  expect(checkPins(ALL_PINNED)).toHaveLength(0);
});

test('flags caret prefix on anthropic sdk', () => {
  const violations = checkPins({ ...ALL_PINNED, '@anthropic-ai/sdk': '^0.100.0' });
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('@anthropic-ai/sdk');
});

test('flags tilde prefix on google generative-ai', () => {
  const violations = checkPins({ ...ALL_PINNED, '@google/generative-ai': '~0.24.0' });
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('@google/generative-ai');
});

test('flags missing package', () => {
  const { openai: _omitted, ...rest } = ALL_PINNED;
  const violations = checkPins(rest);
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('openai');
});

test('does not flag other packages in deps', () => {
  const deps = { ...ALL_PINNED, ajv: '^8.17.1', jest: '^29.7.0' };
  expect(checkPins(deps)).toHaveLength(0);
});

test('reports all violations when multiple packages are floating', () => {
  const deps = {
    '@anthropic-ai/sdk': '^0.100.0',
    '@google/generative-ai': '~0.24.0',
    'openai': '^4.77.0'
  };
  expect(checkPins(deps)).toHaveLength(3);
});
