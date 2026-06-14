'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { appendEntry } = require('../orchestrator/artifact-log');

describe('artifact-log', () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-art-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('creates the pending-review.md file and writes an entry line', () => {
    appendEntry(tmp, 'proj', 'input-handover: /vault/proj/docs/foo.md');
    const p = path.join(tmp, 'proj', 'memory', 'qa', 'pending-review.md');
    const content = fs.readFileSync(p, 'utf8');
    expect(content).toMatch(/^- .+ \| input-handover: \/vault\/proj\/docs\/foo\.md/m);
  });

  it('appends multiple entries as separate lines', () => {
    appendEntry(tmp, 'proj', 'entry-1');
    appendEntry(tmp, 'proj', 'entry-2');
    const content = fs.readFileSync(
      path.join(tmp, 'proj', 'memory', 'qa', 'pending-review.md'), 'utf8'
    );
    expect(content.match(/^- /gm)).toHaveLength(2);
  });

  it('creates parent directories if they do not exist', () => {
    appendEntry(tmp, 'new-proj', 'something');
    expect(fs.existsSync(path.join(tmp, 'new-proj', 'memory', 'qa', 'pending-review.md'))).toBe(true);
  });
});
