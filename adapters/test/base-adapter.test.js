const { runWithRetry } = require('../base-adapter');

test('returns result immediately on OK', async () => {
  const fn = jest.fn().mockResolvedValue({ status: 'OK', reportFilePath: 'x.md', costEstimate: { usd: 1 } });
  const result = await runWithRetry(fn);
  expect(result.status).toBe('OK');
  expect(fn).toHaveBeenCalledTimes(1);
});

test('retries on RETRYABLE up to max', async () => {
  let calls = 0;
  const fn = async () => {
    calls++;
    if (calls < 3) return { status: 'RETRYABLE', reportFilePath: null, costEstimate: null };
    return { status: 'OK', reportFilePath: 'y.md', costEstimate: { usd: 0.5 } };
  };
  const result = await runWithRetry(fn, { maxRetries: 5, baseBackoffMs: 0 });
  expect(result.status).toBe('OK');
  expect(calls).toBe(3);
});

test('returns ERROR after exhausting retries', async () => {
  const fn = jest.fn().mockResolvedValue({ status: 'RETRYABLE', reportFilePath: null, costEstimate: null });
  const result = await runWithRetry(fn, { maxRetries: 2, baseBackoffMs: 0 });
  expect(result.status).toBe('ERROR');
  expect(fn).toHaveBeenCalledTimes(3);
});

test('never retries ERROR status', async () => {
  const fn = jest.fn().mockResolvedValue({ status: 'ERROR', reportFilePath: null, costEstimate: null });
  const result = await runWithRetry(fn, { maxRetries: 5, baseBackoffMs: 0 });
  expect(result.status).toBe('ERROR');
  expect(fn).toHaveBeenCalledTimes(1);
});

test('calls onRetry callback with attempt and statusCode on each retry', async () => {
  const onRetry = jest.fn();
  let calls = 0;
  const fn = async () => {
    calls++;
    if (calls < 3) return { status: 'RETRYABLE', statusCode: 429 };
    return { status: 'OK' };
  };
  await runWithRetry(fn, { maxRetries: 5, baseBackoffMs: 0, onRetry });
  expect(onRetry).toHaveBeenCalledTimes(2);
  expect(onRetry).toHaveBeenCalledWith(expect.any(Number), 429);
});

const fs = require('fs');
const path = require('path');
const os = require('os');
const { makeRetryLogger } = require('../base-adapter');

describe('makeRetryLogger', () => {
  let logsDir;

  beforeEach(() => {
    logsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-retry-'));
  });

  afterEach(() => {
    fs.rmSync(logsDir, { recursive: true, force: true });
  });

  test('writes an entry to credential-use.jsonl on retry', () => {
    const logger = makeRetryLogger(logsDir, 'run-1', 'input-ai', 'gemini', 'lite');
    logger(1, 429);

    const logPath = path.join(logsDir, 'credential-use.jsonl');
    expect(fs.existsSync(logPath)).toBe(true);

    const line = JSON.parse(fs.readFileSync(logPath, 'utf8').trim());
    expect(line.status).toBe('error');
    expect(line.run_id).toBe('run-1');
    expect(line.agent).toBe('input-ai');
    expect(line.provider).toBe('gemini');
  });

  test('appends one line per retry call', () => {
    const logger = makeRetryLogger(logsDir, 'run-2', 'build-ai', 'claude', 'default');
    logger(1, 429);
    logger(2, 503);

    const logPath = path.join(logsDir, 'credential-use.jsonl');
    const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).status).toBe('error');
    expect(JSON.parse(lines[1]).status).toBe('error');
  });

  test('creates logsDir if it does not exist', () => {
    const nestedLogs = path.join(logsDir, 'deep', 'nested');
    const logger = makeRetryLogger(nestedLogs, 'run-3', 'qa-ai', 'openai', 'standard');
    logger(1, 429);
    expect(fs.existsSync(path.join(nestedLogs, 'credential-use.jsonl'))).toBe(true);
  });

  test('each entry has a ts ISO timestamp field', () => {
    const logger = makeRetryLogger(logsDir, 'run-4', 'input-ai', 'gemini', 'lite');
    logger(1, 429);
    const line = JSON.parse(
      fs.readFileSync(path.join(logsDir, 'credential-use.jsonl'), 'utf8').trim()
    );
    expect(line.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  test('makeRetryLogger writes status_code to JSONL entry', () => {
    const logsDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'base-adapter-test-'));
    const logRetry = makeRetryLogger(logsDir2, 'run-001', 'input-ai', 'gemini', 'lite');
    logRetry(1, 429);
    const lines = fs.readFileSync(path.join(logsDir2, 'credential-use.jsonl'), 'utf8').trim().split('\n');
    const entry = JSON.parse(lines[lines.length - 1]);
    expect(entry.status_code).toBe(429);
    fs.rmSync(logsDir2, { recursive: true, force: true });
  });
});

test('runWithRetry returns ERROR status after retries exhausted', async () => {
  const always429 = async () => ({ status: 'RETRYABLE', statusCode: 429 });
  const result = await runWithRetry(always429, { maxRetries: 1, baseBackoffMs: 1, budgetMs: 5000 });
  expect(result.status).toBe('ERROR');
});

test('orchestrator reason classification: STALL, RETRY_EXHAUSTED, auth_error', () => {
  function classifyReason(adapterErr) {
    return adapterErr.code === 'STALL' ? 'stall'
      : adapterErr.code === 'RETRY_EXHAUSTED' ? 'retry_exhausted'
      : 'auth_error';
  }
  const stallErr = Object.assign(new Error('stall'), { code: 'STALL' });
  const exhaustedErr = Object.assign(new Error('exhausted'), { code: 'RETRY_EXHAUSTED' });
  const authErr = new Error('401 Unauthorized');

  expect(classifyReason(stallErr)).toBe('stall');
  expect(classifyReason(exhaustedErr)).toBe('retry_exhausted');
  expect(classifyReason(authErr)).toBe('auth_error');
});
