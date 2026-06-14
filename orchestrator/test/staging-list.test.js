const fs = require('fs');
const os = require('os');
const path = require('path');
const { readDelta, writeCheckpoint } = require('../qa-staging-cursor');
const { appendEntry } = require('../artifact-log');

function tmpVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'staging-test-'));
}

test('readDelta returns empty array when pending-review.md does not exist', () => {
  const vaultRoot = tmpVault();
  expect(readDelta(vaultRoot, 'proj')).toEqual([]);
});

test('readDelta returns all entries when no checkpoint exists', () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'item A');
  appendEntry(vaultRoot, 'proj', 'item B');
  const delta = readDelta(vaultRoot, 'proj');
  expect(delta).toHaveLength(2);
  expect(delta[0]).toContain('item A');
  expect(delta[1]).toContain('item B');
});

test('readDelta returns only entries after last checkpoint', () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'before checkpoint');
  writeCheckpoint(vaultRoot, 'proj', 'run-001');
  appendEntry(vaultRoot, 'proj', 'after checkpoint');
  const delta = readDelta(vaultRoot, 'proj');
  expect(delta).toHaveLength(1);
  expect(delta[0]).toContain('after checkpoint');
});

test('readDelta returns empty array when checkpoint is the last line', () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'old item');
  writeCheckpoint(vaultRoot, 'proj', 'run-001');
  expect(readDelta(vaultRoot, 'proj')).toEqual([]);
});

test('readDelta uses the LAST checkpoint when multiple exist', () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'item 1');
  writeCheckpoint(vaultRoot, 'proj', 'run-001');
  appendEntry(vaultRoot, 'proj', 'item 2');
  writeCheckpoint(vaultRoot, 'proj', 'run-002');
  appendEntry(vaultRoot, 'proj', 'item 3');
  const delta = readDelta(vaultRoot, 'proj');
  expect(delta).toHaveLength(1);
  expect(delta[0]).toContain('item 3');
});

test('writeCheckpoint creates file with [CHECKPOINT] marker', () => {
  const vaultRoot = tmpVault();
  writeCheckpoint(vaultRoot, 'proj', 'run-001');
  const listPath = path.join(vaultRoot, 'proj', 'memory', 'qa', 'pending-review.md');
  const content = fs.readFileSync(listPath, 'utf8');
  expect(content).toContain('[CHECKPOINT]');
  expect(content).toContain('run=run-001');
});

test('appendEntry creates file with list marker', () => {
  const vaultRoot = tmpVault();
  appendEntry(vaultRoot, 'proj', 'some artifact written');
  const listPath = path.join(vaultRoot, 'proj', 'memory', 'qa', 'pending-review.md');
  const content = fs.readFileSync(listPath, 'utf8');
  expect(content).toContain('- ');
  expect(content).toContain('some artifact written');
});
