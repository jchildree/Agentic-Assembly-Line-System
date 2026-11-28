'use strict';

const fs = require('fs');
const path = require('path');

const SKILLS_FOR_STATE = {
  INPUT_RUNNING: ['writing-plans', 'diagnose'],
  BUILD_RUNNING: [
    'writing-plans',
    'executing-plans',
    'tdd-guide',
    'tdd-enforce',
    'diagnose',
    'systematic-debugging',
    'verification-before-completion',
  ],
  QA_RUNNING: ['diagnose', 'systematic-debugging', 'verification-before-completion'],
};

function stripFrontmatter(content) {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return content;
  return content.slice(end + 4).trimStart();
}

function loadSkillsForState(state, skillsRoot) {
  const names = SKILLS_FOR_STATE[state];
  if (!names || names.length === 0) return '';

  const sections = [];
  for (const name of names) {
    const filePath = path.join(skillsRoot, name, 'SKILL.md');
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    const body = stripFrontmatter(raw);
    if (body.trim()) sections.push(body.trim());
  }

  if (sections.length === 0) return '';
  return '\n\n---\n# Injected Skills\n\n' + sections.join('\n\n---\n\n');
}

module.exports = { loadSkillsForState };
