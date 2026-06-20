const { isAuthError } = require('../auth-error');

test('true for SDK 401/403 status (Gemini/OpenAI rethrow)', () => {
  expect(isAuthError(Object.assign(new Error('Unauthorized'), { status: 401 }))).toBe(true);
  expect(isAuthError(Object.assign(new Error('Forbidden'), { status: 403 }))).toBe(true);
  expect(isAuthError(Object.assign(new Error('x'), { statusCode: 401 }))).toBe(true);
});

test('true for claude CLI auth phrases in the message', () => {
  expect(isAuthError(new Error('Invalid x-api-key'))).toBe(true);
  expect(isAuthError(new Error('Please run /login to authenticate'))).toBe(true);
  expect(isAuthError(new Error('OAuth token has expired'))).toBe(true);
  expect(isAuthError(new Error('API key not valid'))).toBe(true);
});

test('FALSE for the real run-1781978128726 non-auth CLI failure', () => {
  const msg = 'Command failed: claude -p ...prompt... --model claude-haiku-4-5-20251001 '
    + '--dangerously-skip-permissions\nWarning: no stdin data received in 3s, proceeding without it.';
  expect(isAuthError(new Error(msg))).toBe(false);
});

test('FALSE for generic errors, non-auth status, and null', () => {
  expect(isAuthError(new Error('boom'))).toBe(false);
  expect(isAuthError(Object.assign(new Error('rate'), { status: 429 }))).toBe(false);
  expect(isAuthError(Object.assign(new Error('server'), { status: 500 }))).toBe(false);
  expect(isAuthError(null)).toBe(false);
  expect(isAuthError(undefined)).toBe(false);
});
