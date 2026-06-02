const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildCompletionReport } = require('../build-report');

test('buildCompletionReport returns non-empty HTML string', () => {
  const html = buildCompletionReport({
    runId: 'run-001',
    projectSlug: 'my-proj',
    summary: 'Built the app.',
    artifacts: [{ path: 'src/index.js', sha256: 'abc123' }],
    openIssues: ['minor: consider adding a linter']
  });
  expect(typeof html).toBe('string');
  expect(html).toContain('<!DOCTYPE html>');
  expect(html).toContain('my-proj');
  expect(html).toContain('Built the app.');
  expect(html).toContain('src/index.js');
  expect(html).toContain('minor: consider adding a linter');
});

test('buildCompletionReport works with empty artifacts and issues', () => {
  const html = buildCompletionReport({
    runId: 'run-002',
    projectSlug: 'proj',
    summary: 'Build complete.',
    artifacts: [],
    openIssues: []
  });
  expect(html).toContain('<!DOCTYPE html>');
  expect(html).toContain('Build complete.');
});
