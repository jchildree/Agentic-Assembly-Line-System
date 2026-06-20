const { buildQAReport } = require('../qa-report');

test('approved verdict renders APPROVED label', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'approved', findings: [], openIssues: [] });
  expect(html).toContain('APPROVED');
  expect(html).toContain('class="approved"');
});

test('blocked verdict renders BLOCKED label', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'blocked', findings: [], openIssues: [] });
  expect(html).toContain('BLOCKED');
  expect(html).toContain('class="blocked"');
});

test('questions verdict renders QUESTIONS FOR INPUT AI label', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'questions', findings: [], openIssues: [] });
  expect(html).toContain('QUESTIONS FOR INPUT AI');
  expect(html).toContain('class="questions"');
});

test('findings render as table rows', () => {
  const findings = [
    { severity: 'error', description: 'Missing auth check' },
    { severity: 'warning', description: 'Unused variable x' }
  ];
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'blocked', findings, openIssues: [] });
  expect(html).toContain('Missing auth check');
  expect(html).toContain('Unused variable x');
  expect(html).toContain('error');
  expect(html).toContain('warning');
});

test('open issues render as list items', () => {
  const html = buildQAReport({
    runId: 'r1', projectSlug: 'proj', verdict: 'approved',
    findings: [], openIssues: ['Consider adding retry logic', 'Log format inconsistent']
  });
  expect(html).toContain('Consider adding retry logic');
  expect(html).toContain('Log format inconsistent');
  expect(html).toContain('<li>');
});

test('buildReportRef renders when provided', () => {
  const html = buildQAReport({
    runId: 'r1', projectSlug: 'proj', verdict: 'approved',
    findings: [], openIssues: [], buildReportRef: 'proj/docs/build-completion-r1.html'
  });
  expect(html).toContain('proj/docs/build-completion-r1.html');
});

test('buildReportRef omitted when not provided', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'approved', findings: [], openIssues: [] });
  expect(html).not.toContain('Build Report');
});

test('HTML-escapes XSS in projectSlug and findings', () => {
  const html = buildQAReport({
    runId: 'r1', projectSlug: '<script>alert(1)</script>',
    verdict: 'approved',
    findings: [{ severity: 'info', description: '<b>bad</b>' }],
    openIssues: ['<img src=x>']
  });
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('<b>bad</b>');
  expect(html).not.toContain('<img');
  expect(html).toContain('&lt;script&gt;');
});

test('empty findings renders no-findings row', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'approved', findings: [], openIssues: [] });
  expect(html).toContain('No findings.');
});

test('empty openIssues renders None', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'approved', findings: [], openIssues: [] });
  expect(html).toContain('None.');
});

test('renders a MEDIA GENERATED verdict label', () => {
  const html = buildQAReport({ runId: 'r1', projectSlug: 'proj', verdict: 'media', findings: [], openIssues: [], buildReportRef: null });
  expect(html).toContain('MEDIA GENERATED');
});
