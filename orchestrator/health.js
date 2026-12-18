'use strict';

// Public health contract (docs/deploy/health-contract.md). The body is
// deliberately generic: no error text, no connection strings, no hostnames.

const DEFAULT_DB_TIMEOUT_MS = 1000;

function boundedPing(ping, timeoutMs) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('db ping timeout')), timeoutMs);
  });
  const attempt = Promise.resolve().then(() => ping());
  return Promise.race([attempt, timeout]).finally(() => clearTimeout(timer));
}

// 'skipped' for the file backend (or any store without ping), 'up' / 'down'
// for a store that can ping.
async function probeDb(store, timeoutMs = DEFAULT_DB_TIMEOUT_MS) {
  if (!store || store.kind !== 'postgres') return 'skipped';
  if (typeof store.ping !== 'function') return 'down';
  try {
    await boundedPing(() => store.ping(), timeoutMs);
    return 'up';
  } catch (_err) {
    return 'down';
  }
}

function buildHealthResult({ version, gateway, db }) {
  const ok = db !== 'down';
  return { status: ok ? 200 : 503, body: { ok, version, gateway, db } };
}

module.exports = { DEFAULT_DB_TIMEOUT_MS, probeDb, buildHealthResult };
