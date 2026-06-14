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
