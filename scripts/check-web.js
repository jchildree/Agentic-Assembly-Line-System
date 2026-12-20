// scripts/check-web.js
const fs = require('fs');
const path = require('path');

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function checkWeb(dir) {
  const problems = [];
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    if (/[^\x00-\x7F]/.test(text)) problems.push(rel + ': non-ASCII characters');
    if (!rel.endsWith('.html')) continue;
    if (!/http-equiv="Content-Security-Policy"/.test(text)) problems.push(rel + ': missing Content-Security-Policy meta');
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text)) problems.push(rel + ': inline script');
    const refs = [];
    text.replace(/\b(?:src|href)="(\/web\/[^"#?]+)"/g, function (m, u) { refs.push(u); return m; });
    for (const u of refs) {
      if (u === '/web/config.js') continue;
      const target = path.join(dir, u.slice('/web/'.length));
      if (!fs.existsSync(target)) problems.push(rel + ': missing asset ' + u);
    }
  }
  return problems;
}

module.exports = { checkWeb };

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'web');
  const problems = checkWeb(dir);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('web/ OK');
}
