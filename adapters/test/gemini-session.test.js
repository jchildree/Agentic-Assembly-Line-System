const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHistory, saveHistory, sessionPath } = require('../gemini-session');

let runsDir;
beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-sess-'));
});
afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
});

const HISTORY = [
  { role: 'user', parts: [{ text: 'hello' }] },
  { role: 'model', parts: [{ text: 'hi there' }] },
];

test('saveHistory then loadHistory round-trips the Content array', () => {
  saveHistory(runsDir, 'run-1', HISTORY);
  expect(loadHistory(runsDir, 'run-1')).toEqual(HISTORY);
});

test('saveHistory writes runs/<runId>/input-ai-session.json with runId + updatedAt', () => {
  saveHistory(runsDir, 'run-2', HISTORY);
  const raw = JSON.parse(fs.readFileSync(sessionPath(runsDir, 'run-2'), 'utf8'));
  expect(raw.runId).toBe('run-2');
  expect(raw.history).toEqual(HISTORY);
  expect(typeof raw.updatedAt).toBe('string');
});

test('saveHistory creates the run directory if missing', () => {
  expect(() => saveHistory(runsDir, 'never-made', HISTORY)).not.toThrow();
  expect(fs.existsSync(sessionPath(runsDir, 'never-made'))).toBe(true);
});

test('loadHistory returns [] when the file is missing', () => {
  expect(loadHistory(runsDir, 'no-such-run')).toEqual([]);
});

test('loadHistory returns [] when the file is corrupt JSON', () => {
  const dir = path.join(runsDir, 'run-bad');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(sessionPath(runsDir, 'run-bad'), '{ not json', 'utf8');
  expect(loadHistory(runsDir, 'run-bad')).toEqual([]);
});

test('loadHistory returns [] when history field is not an array', () => {
  saveHistory(runsDir, 'run-shape', HISTORY);
  fs.writeFileSync(sessionPath(runsDir, 'run-shape'), JSON.stringify({ runId: 'run-shape', history: 'oops' }), 'utf8');
  expect(loadHistory(runsDir, 'run-shape')).toEqual([]);
});

test('saveHistory tolerates a null/undefined history by writing []', () => {
  saveHistory(runsDir, 'run-null', null);
  expect(loadHistory(runsDir, 'run-null')).toEqual([]);
});
