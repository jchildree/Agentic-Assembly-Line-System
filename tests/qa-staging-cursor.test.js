'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { readDelta, writeCheckpoint } = require('../orchestrator/qa-staging-cursor');
const { appendEntry } = require('../orchestrator/artifact-log');

describe('qa-staging-cursor', () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-qa-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('readDelta returns empty array when file does not exist', () => {
    expect(readDelta(tmp, 'proj')).toEqual([]);
  });

  it('readDelta returns all entry lines when no checkpoint exists', () => {
    appendEntry(tmp, 'proj', 'entry-1');
    appendEntry(tmp, 'proj', 'entry-2');
    const delta = readDelta(tmp, 'proj');
    expect(delta).toHaveLength(2);
    expect(delta[0]).toContain('entry-1');
    expect(delta[1]).toContain('entry-2');
  });

  it('readDelta returns only entries after the last checkpoint', () => {
    appendEntry(tmp, 'proj', 'before');
    writeCheckpoint(tmp, 'proj', 'run-1');
    appendEntry(tmp, 'proj', 'after');
    const delta = readDelta(tmp, 'proj');
    expect(delta).toHaveLength(1);
    expect(delta[0]).toContain('after');
  });

  it('readDelta uses only the LAST checkpoint when multiple exist', () => {
    appendEntry(tmp, 'proj', 'a');
    writeCheckpoint(tmp, 'proj', 'run-1');
    appendEntry(tmp, 'proj', 'b');
    writeCheckpoint(tmp, 'proj', 'run-2');
    appendEntry(tmp, 'proj', 'c');
    const delta = readDelta(tmp, 'proj');
    expect(delta).toHaveLength(1);
    expect(delta[0]).toContain('c');
  });

  it('writeCheckpoint marker appears between entries in the file', () => {
    appendEntry(tmp, 'proj', 'first');
    writeCheckpoint(tmp, 'proj', 'run-x');
    appendEntry(tmp, 'proj', 'second');
    const content = fs.readFileSync(
      path.join(tmp, 'proj', 'memory', 'qa', 'pending-review.md'), 'utf8'
    );
    expect(content).toContain('[CHECKPOINT]');
    const checkpointIdx = content.indexOf('[CHECKPOINT]');
    const firstEntryIdx = content.indexOf('- ');
    expect(checkpointIdx).toBeGreaterThan(firstEntryIdx);
  });
});
