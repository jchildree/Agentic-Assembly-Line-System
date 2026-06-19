const { evaluateSessionLimit } = require('../tier-limits');

const LIMITS = { free: { maxSessions: 1 }, pro: { maxSessions: 5 } };

test('allows a new session below the tier limit', () => {
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: 2, limitsByTier: LIMITS }).proceed).toBe(true);
});

test('denies a new session at the tier limit', () => {
  const v = evaluateSessionLimit({ tier: 'free', activeSessions: 1, limitsByTier: LIMITS });
  expect(v.proceed).toBe(false);
  expect(v.reason).toMatch(/limit/i);
});

test('an unknown tier fails closed (denies)', () => {
  expect(evaluateSessionLimit({ tier: 'ghost', activeSessions: 0, limitsByTier: LIMITS }).proceed).toBe(false);
});

test('bad activeSessions or missing limits map fails closed', () => {
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: NaN, limitsByTier: LIMITS }).proceed).toBe(false);
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: -1, limitsByTier: LIMITS }).proceed).toBe(false);
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: 0, limitsByTier: null }).proceed).toBe(false);
  expect(evaluateSessionLimit().proceed).toBe(false); // no args
});

test('a non-number maxSessions in the tier rule fails closed', () => {
  const bad = { pro: { maxSessions: '5' } };
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: 0, limitsByTier: bad }).proceed).toBe(false);
});
