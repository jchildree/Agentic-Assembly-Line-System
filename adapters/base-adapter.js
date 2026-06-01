const DEFAULT_MAX_RETRIES = 6;
const DEFAULT_BASE_BACKOFF_MS = 1000;
const DEFAULT_BUDGET_MS = 30 * 60 * 1000;

async function runWithRetry(fn, {
  maxRetries    = DEFAULT_MAX_RETRIES,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  budgetMs      = DEFAULT_BUDGET_MS
} = {}) {
  const deadline = Date.now() + budgetMs;
  let attempt = 0;

  while (attempt <= maxRetries && Date.now() < deadline) {
    const result = await fn(attempt);
    if (result.status !== 'RETRYABLE') return result;
    attempt++;
    if (attempt > maxRetries || Date.now() >= deadline) break;
    await _sleep(baseBackoffMs * Math.pow(2, attempt - 1));
  }

  return { status: 'ERROR', reportFilePath: null, costEstimate: null };
}

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { runWithRetry, DEFAULT_MAX_RETRIES, DEFAULT_BUDGET_MS };
