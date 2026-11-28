'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadSkillsForState } = require('../skill-dispatcher');

function makeSkillsRoot(skills) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
  for (const [name, body] of Object.entries(skills)) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'SKILL.md'), body, 'utf8');
  }
  return root;
}

afterEach(() => {});

test('returns empty string for unknown state', () => {
  const root = makeSkillsRoot({});
  expect(loadSkillsForState('UAT_RUNNING', root)).toBe('');
});

test('returns empty string when skill files are missing', () => {
  const root = makeSkillsRoot({});
  expect(loadSkillsForState('BUILD_RUNNING', root)).toBe('');
});

test('strips YAML frontmatter from skill body', () => {
  const root = makeSkillsRoot({
    'writing-plans': '---\nname: writing-plans\n---\n# Writing Plans\n\nContent here.',
  });
  const result = loadSkillsForState('INPUT_RUNNING', root);
  expect(result).toContain('# Writing Plans');
  expect(result).not.toContain('name: writing-plans');
});

test('concatenates multiple skills with separator', () => {
  const root = makeSkillsRoot({
    'writing-plans': '---\nname: wp\n---\nWP body.',
    diagnose: '---\nname: d\n---\nDiagnose body.',
  });
  const result = loadSkillsForState('INPUT_RUNNING', root);
  expect(result).toContain('WP body.');
  expect(result).toContain('Diagnose body.');
  expect(result).toContain('# Injected Skills');
});

test('BUILD_RUNNING loads more skills than QA_RUNNING', () => {
  const names = [
    'writing-plans', 'executing-plans', 'tdd-guide', 'tdd-enforce',
    'diagnose', 'systematic-debugging', 'verification-before-completion',
  ];
  const skills = Object.fromEntries(names.map(n => [n, `body of ${n}`]));
  const root = makeSkillsRoot(skills);

  const build = loadSkillsForState('BUILD_RUNNING', root);
  const qa = loadSkillsForState('QA_RUNNING', root);

  expect(build.length).toBeGreaterThan(qa.length);
  expect(build).toContain('body of tdd-guide');
  expect(qa).not.toContain('body of tdd-guide');
});

test('skill without frontmatter passes through unchanged', () => {
  const root = makeSkillsRoot({ diagnose: 'Raw content no frontmatter.' });
  const result = loadSkillsForState('QA_RUNNING', root);
  expect(result).toContain('Raw content no frontmatter.');
});
