const os = require('os');
const path = require('path');
const fs = require('fs');
const { synthesizeBuildIssueHandover } = require('../build-issue-handover');
const { readAndValidateHandover } = require('../handover-producer');

let runsDir;
beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-bih-'));
});
afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
});

test('produces a valid RETURNED build-ai -> input-ai envelope', () => {
  const out = synthesizeBuildIssueHandover({
    runsDir, runId: 'run-x', projectSlug: 'demo',
    reason: 'stall', detail: 'no output for 120s'
  });
  expect(fs.existsSync(out)).toBe(true);

  const env = readAndValidateHandover(out);
  expect(env.from_agent).toBe('build-ai');
  expect(env.to_agent).toBe('input-ai');
  expect(env.status).toBe('RETURNED');
  expect(env.blockers.length).toBeGreaterThan(0);
  expect(env.blockers[0]).toContain('no output for 120s');
});

test('falls back to a generic message for an unknown reason', () => {
  const out = synthesizeBuildIssueHandover({
    runsDir, runId: 'run-y', projectSlug: 'demo', reason: 'something_weird', detail: null
  });
  const env = readAndValidateHandover(out);
  expect(env.blockers[0]).toContain('something_weird');
});
