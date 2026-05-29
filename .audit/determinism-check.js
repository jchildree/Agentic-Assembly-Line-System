#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const CHECKS = [
  { label: 'adr/next-adr-number.sh', cmd: 'bash', args: ['.claude/skills/adr/next-adr-number.sh', 'docs'] },
  { label: 'phase/check-focus-invariant.sh', cmd: 'bash', args: ['.claude/skills/phase/check-focus-invariant.sh'] },
  { label: 'scaffold-exercises/next-section.sh', cmd: 'bash', args: ['.claude/skills/scaffold-exercises/next-section.sh'] },
];

function run() {
  let failed = 0;
  for (const c of CHECKS) {
    const scriptPath = path.join(ROOT, c.args[0]);
    if (!fs.existsSync(scriptPath)) {
      process.stdout.write(`SKIP ${c.label} (not found)\n`);
      continue;
    }
    const res = spawnSync(c.cmd, c.args, { cwd: ROOT, encoding: 'utf8' });
    if (res.status === 0) {
      process.stdout.write(`PASS ${c.label}\n`);
    } else {
      failed++;
      const err = (res.stderr || res.stdout || '').trim().split('\n').slice(0, 3).join(' | ');
      process.stdout.write(`FAIL ${c.label} (exit ${res.status}): ${err}\n`);
    }
  }
  if (failed > 0) {
    process.stdout.write(`\n${failed} determinism check(s) failed.\n`);
    process.exit(1);
  }
  process.stdout.write('\nAll determinism checks passed.\n');
}

run();
