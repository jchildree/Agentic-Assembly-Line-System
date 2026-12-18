'use strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function once(base, requireDb) {
  const res = await fetch(base.replace(/\/$/, '') + '/health', {
    signal: AbortSignal.timeout(5000),
  });
  if (res.status !== 200) return { ok: false, reason: 'status ' + res.status };
  const body = await res.json();
  if (body.ok !== true) return { ok: false, reason: 'ok flag not true' };
  if (typeof body.version !== 'string') return { ok: false, reason: 'missing version' };
  if (body.db === 'down') return { ok: false, reason: 'db is down' };
  if (requireDb && body.db !== 'up') return { ok: false, reason: 'db is ' + body.db };
  return { ok: true, body };
}

async function check(base, { requireDb = false, retries = 1, delayMs = 1500 } = {}) {
  let last = { ok: false, reason: 'not attempted' };
  for (let i = 0; i < retries; i++) {
    try {
      last = await once(base, requireDb);
    } catch (err) {
      last = { ok: false, reason: 'unreachable: ' + err.message };
    }
    if (last.ok) return last;
    if (i < retries - 1) await sleep(delayMs);
  }
  return last;
}

async function main(argv) {
  const ri = argv.indexOf('--retries');
  const retries = ri >= 0 ? Number(argv[ri + 1]) || 1 : 1;
  const base = argv.find((a, i) => !a.startsWith("--") && (ri < 0 || i !== ri + 1));
  if (!base) {
    console.error('usage: node scripts/smoke-health.js <base-url> [--require-db] [--retries N]');
    return 2;
  }
  const r = await check(base, { requireDb: argv.includes('--require-db'), retries });
  console.log(r.ok ? 'health OK ' + JSON.stringify(r.body) : 'health FAIL: ' + r.reason);
  return r.ok ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2)).then(c => { process.exitCode = c; });

module.exports = { check };
