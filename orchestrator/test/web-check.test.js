// orchestrator/test/web-check.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkWeb } = require('../../scripts/check-web');

function tmpWeb(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webchk-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}
const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">';

test('flags inline scripts, missing csp, missing assets, and non-ascii', () => {
  const dir = tmpWeb({
    'a.html': '<html><head><script>alert(1)</script></head></html>',
    'b.html': '<html><head>' + CSP + '<script src="/web/missing.js"></script></head></html>',
    'c.html': '<html><head>' + CSP + '</head><body>caf\u00e9</body></html>',
  });
  const problems = checkWeb(dir).join('\n');
  expect(problems).toMatch(/a\.html: inline script/);
  expect(problems).toMatch(/a\.html: missing Content-Security-Policy/);
  expect(problems).toMatch(/b\.html: missing asset \/web\/missing\.js/);
  expect(problems).toMatch(/c\.html: non-ASCII/);
});

test('passes a clean page; /web/config.js is exempt', () => {
  const dir = tmpWeb({
    'ok.html': '<html><head>' + CSP + '<link rel="stylesheet" href="/web/style.css"><script src="/web/config.js"></script><script src="/web/app.js"></script></head></html>',
    'style.css': 'body{}',
    'app.js': 'var a=1;',
  });
  expect(checkWeb(dir)).toEqual([]);
});

test('the real web/ directory is clean', () => {
  expect(checkWeb(path.join(__dirname, '..', '..', 'web'))).toEqual([]);
});
