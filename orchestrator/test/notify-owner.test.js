'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { notifyOwner } = require('../notify-owner');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('writes notification.txt under runs/{runId}/', () => {
  notifyOwner(tmpDir, 'run-001', 'stall detected');
  const content = fs.readFileSync(path.join(tmpDir, 'run-001', 'notification.txt'), 'utf8');
  expect(content).toContain('stall detected');
});

test('creates runs/{runId}/ directory if missing', () => {
  const runsDir = path.join(tmpDir, 'runs');
  notifyOwner(runsDir, 'run-abc', 'auth error');
  expect(fs.existsSync(path.join(runsDir, 'run-abc', 'notification.txt'))).toBe(true);
});

test('writes OWNER_NOTIFY prefix to stderr', () => {
  const spy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
  notifyOwner(tmpDir, 'run-002', 'provider stall');
  expect(spy).toHaveBeenCalledWith(expect.stringContaining('OWNER_NOTIFY'));
  expect(spy).toHaveBeenCalledWith(expect.stringContaining('provider stall'));
  spy.mockRestore();
});
