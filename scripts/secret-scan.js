const { execSync } = require('child_process');
const fs = require('fs');

const KEY_PATTERNS = [
  { name: 'Gemini/Google',  re: /AIzaSy[0-9A-Za-z_-]{33}/ },
  { name: 'Anthropic',      re: /sk-ant-[0-9A-Za-z_-]{20,}/ },
  { name: 'OpenAI',         re: /sk-[A-Za-z0-9]{20,}/ },
  { name: 'generic-secret', re: /(?:api[_-]?key|secret|password)\s*[:=]\s*["']?[A-Za-z0-9_\-]{16,}/i }
];

const stagedOutput = execSync('git diff --cached --name-only --diff-filter=ACM', { encoding: 'utf8' });
const staged = stagedOutput.trim().split('\n').filter(Boolean);

const SCAN_EXCLUDES = [/[\/\\]test[\/\\]/, /\.test\.[jt]s$/, /^docs[\/\\]superpowers[\/\\]plans[\/\\]/];
const filesToScan = staged.filter(f => !SCAN_EXCLUDES.some(re => re.test(f)));

let found = false;
for (const file of filesToScan) {
  if (!fs.existsSync(file)) continue;
  const content = fs.readFileSync(file, 'utf8');
  for (const { name, re } of KEY_PATTERNS) {
    if (re.test(content)) {
      process.stderr.write(`SECRET DETECTED [${name}] in ${file}\n`);
      found = true;
    }
  }
}

if (found) {
  process.stderr.write('Commit blocked. Remove secrets and retry.\n');
  process.exit(1);
}
