'use strict';

const { scrubSecrets, createGatewayAdapter } = require('../gateway');
const { createTenantContext } = require('../../orchestrator/tenant-scope');

// ---- SUB-TASK 1: pure log scrubber ----

test('scrubSecrets redacts Authorization headers and sk- keys', () => {
  const line = 'POST /v1/chat Authorization: Bearer sk-live-ABCDEF123 ok';
  const out = scrubSecrets(line);
  expect(out).not.toContain('sk-live-ABCDEF123');
  expect(out).toContain('[REDACTED]');
});

test('scrubSecrets handles a non-string input by returning it unchanged', () => {
  expect(scrubSecrets(undefined)).toBe(undefined);
});
