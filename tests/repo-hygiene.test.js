const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

describe('repo hygiene', () => {
  const claude = read('CLAUDE.md');
  const pkg = JSON.parse(read('package.json'));

  test('no circular placeholders or stale AGENTS pointer', () => {
    expect(claude).not.toMatch(/\[\[(SETUP|CLAUDE)\]\]/);
    expect(read('AGENTS.md')).not.toMatch(/\[\[(SETUP|CLAUDE)\]\]/);
    expect(claude).not.toMatch(/look at AGENTS\.md/i);
  });

  test('CLAUDE.md is ASCII only', () => {
    expect(/[^\x00-\x7F]/.test(claude)).toBe(false);
  });

  test('every npm script named in CLAUDE.md exists', () => {
    const named = ['server', 'app', 'app:dev', 'build:web', 'mint:jwt', 'check:pins', 'test:wire'];
    for (const s of named) {
      expect(pkg.scripts[s]).toBeDefined();
      expect(claude).toContain('npm run ' + s);
    }
  });

  test('every top-level dir in CLAUDE.md layout exists', () => {
    const dirs = ['app', 'web', 'ds-kit', 'server', 'infra', 'tests', 'skills', 'the-question',
      'adapters', 'cli', 'config', 'docs', 'hooks', 'orchestrator', 'schemas', 'scripts'];
    for (const d of dirs) {
      expect(exists(d)).toBe(true);
      expect(claude).toMatch(new RegExp('^' + d + '/', 'm'));
    }
  });

  test('hosted layer section names real modules', () => {
    for (const f of ['api-router', 'tenant-scope', 'wallet', 'cap-guard', 'stripe-webhook-endpoint', 'server']) {
      expect(exists('orchestrator/' + f + '.js')).toBe(true);
      expect(claude).toContain(f + '.js');
    }
  });

  test('skill count in CLAUDE.md matches .claude/skills', () => {
    const n = fs.readdirSync(path.join(ROOT, '.claude/skills')).length;
    expect(claude).toContain(n + ' skills');
  });

  test('root has no strays', () => {
    const strays = ['settings.json', 'settings.local.json', 'Case - TEst Case.md',
      'Source - TEst Source.md', 'Suspect - Test Suspect.md', 'HTML import', '.design-import',
      'AAL Dashboard.canvas', 'Project Map.canvas'];
    for (const s of strays) expect(exists(s)).toBe(false);
    const rootFiles = fs.readdirSync(ROOT);
    expect(rootFiles.filter((f) => /\.png$/i.test(f))).toEqual([]);
  });

  test('archived material present', () => {
    expect(exists('docs/archive/root-strays')).toBe(true);
    expect(exists('docs/archive/html-import')).toBe(true);
    expect(exists('docs/archive/design-import')).toBe(true);
  });
});
