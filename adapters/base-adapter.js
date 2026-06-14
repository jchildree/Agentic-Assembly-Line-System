const fs = require('fs');
const path = require('path');

const DEFAULT_MAX_RETRIES = 6;
const DEFAULT_BASE_BACKOFF_MS = 2000;
const DEFAULT_MAX_BACKOFF_MS  = 60_000;
const DEFAULT_BUDGET_MS = 30 * 60 * 1000;

async function runWithRetry(fn, {
  maxRetries    = DEFAULT_MAX_RETRIES,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxBackoffMs  = DEFAULT_MAX_BACKOFF_MS,
  budgetMs      = DEFAULT_BUDGET_MS,
  onRetry       = null
} = {}) {
  const deadline = Date.now() + budgetMs;
  let attempt = 0;

  while (attempt <= maxRetries && Date.now() < deadline) {
    const result = await fn(attempt);
    if (result.status !== 'RETRYABLE') return result;
    attempt++;
    if (attempt > maxRetries || Date.now() >= deadline) break;
    if (onRetry) onRetry(attempt, result.statusCode);
    await _sleep(Math.min(baseBackoffMs * Math.pow(2, attempt - 1), maxBackoffMs));
  }

  return { status: 'ERROR', reportFilePath: null, costEstimate: null };
}

function makeRetryLogger(logsDir, runId, agentId, provider, tier) {
  return function logRetry(attempt, statusCode) {
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      run_id: runId,
      agent: agentId,
      provider,
      tier,
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: 0,
      status: 'error',
      status_code: statusCode || null
    });
    try {
      fs.mkdirSync(logsDir, { recursive: true });
      fs.appendFileSync(path.join(logsDir, 'credential-use.jsonl'), entry + '\n');
    } catch (_) {}
  };
}

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { runWithRetry, makeRetryLogger, DEFAULT_MAX_RETRIES, DEFAULT_MAX_BACKOFF_MS, DEFAULT_BUDGET_MS };
