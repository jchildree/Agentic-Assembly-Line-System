#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, '.claude', 'skills');
const STATE_FILE = path.join(__dirname, 'state.json');

function parseArgs(argv) {
  const args = { dryRun: false, limit: null, skills: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--limit') args.limit = Number(argv[++i]);
    else if (a === '--skills') args.skills = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown arg: ${a}`);
  }
  return args;
}

function loadState() {
  const raw = fs.readFileSync(STATE_FILE, 'utf8');
  return JSON.parse(raw);
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function discoverSkills() {
  return fs
    .readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(SKILLS_DIR, d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort();
}

function selectChunk(skills, state, limit) {
  const ranked = skills
    .map((name) => ({ name, lastAudited: (state.skills[name] && state.skills[name].lastAudited) || null }))
    .sort((a, b) => {
      if (a.lastAudited === b.lastAudited) return a.name.localeCompare(b.name);
      if (a.lastAudited === null) return -1;
      if (b.lastAudited === null) return 1;
      return a.lastAudited.localeCompare(b.lastAudited);
    });
  return ranked.slice(0, limit).map((r) => r.name);
}

function buildPrompt(chunk) {
  return [
    'Run the /audit skill on ONLY these skills (do not scan others):',
    chunk.map((s) => `- ${s}`).join('\n'),
    '',
    'Apply all three lenses (visibility, determinism, composability).',
    'Propose changes only. Do not modify any file. Output the punch-list table and a per-skill findings count.',
  ].join('\n');
}

function runClaude(prompt) {
  const out = execFileSync('claude', ['-p', prompt], { encoding: 'utf8', cwd: ROOT });
  return out;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    process.stdout.write(
      [
        'Usage: node .audit/run.js [--dry-run] [--limit N] [--skills a,b,c]',
        '',
        '  --dry-run      Print the selected chunk and the prompt; do NOT call claude, do NOT write the ledger.',
        '  --limit N      Audit N skills this run (default: chunkSize in state.json, 10).',
        '  --skills a,b   Audit an explicit comma-separated list instead of least-recently-audited selection.',
        '',
      ].join('\n')
    );
    return;
  }

  const state = loadState();
  const all = discoverSkills();
  const limit = args.limit || state.chunkSize || 10;
  const chunk = args.skills ? args.skills.filter((s) => all.includes(s)) : selectChunk(all, state, limit);

  if (args.skills) {
    const missing = args.skills.filter((s) => !all.includes(s));
    if (missing.length) process.stderr.write(`warning: skipping unknown skills: ${missing.join(', ')}\n`);
  }

  const prompt = buildPrompt(chunk);

  process.stdout.write(`Total skills: ${all.length}\n`);
  process.stdout.write(`Selected this run (${chunk.length}): ${chunk.join(', ')}\n\n`);

  if (args.dryRun) {
    process.stdout.write('--- DRY RUN: prompt that WOULD be sent to claude -p ---\n');
    process.stdout.write(prompt + '\n');
    process.stdout.write('--- end prompt (ledger NOT updated) ---\n');
    return;
  }

  process.stdout.write('Invoking claude -p ...\n');
  const output = runClaude(prompt);
  process.stdout.write(output + '\n');

  const ts = new Date().toISOString();
  for (const name of chunk) {
    state.skills[name] = { lastAudited: ts, status: 'audited' };
  }
  state.lastRun = ts;
  saveState(state);
  process.stdout.write(`Ledger updated for ${chunk.length} skills at ${ts}\n`);
}

main();
