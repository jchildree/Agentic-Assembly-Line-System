'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const LEGACY = path.join(ROOT, 'server');
const REQ = /(?:require\(\s*|from\s+|import\(\s*)['"](\.{1,2}\/[^'"]*)['"]/g;

describe('single canonical backend', () => {
  test('legacy server/ directory no longer exists', () => {
    expect(fs.existsSync(LEGACY)).toBe(false);
  });

  test('no tracked JS file resolves a relative import into the legacy server/ tree', () => {
    const files = execFileSync('git', ['ls-files', '*.js'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
    const offenders = [];
    for (const f of files) {
      const abs = path.join(ROOT, f);
      if (!fs.existsSync(abs)) continue;
      const src = fs.readFileSync(abs, 'utf8');
      for (const m of src.matchAll(REQ)) {
        const target = path.resolve(path.dirname(abs), m[1]);
        if (target === LEGACY || target.startsWith(LEGACY + path.sep)) offenders.push(`${f}: ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('package.json server script runs orchestrator/server.js', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.server).toBe('node orchestrator/server.js');
  });

  test('vite web build does not write into server/ or web/', () => {
    const cfg = fs.readFileSync(path.join(ROOT, 'vite.web.config.js'), 'utf8');
    expect(cfg).toContain("outDir: '../dist/web'");
  });
});
