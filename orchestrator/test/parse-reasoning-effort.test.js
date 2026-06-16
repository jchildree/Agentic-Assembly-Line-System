const { parseReasoningEffort } = require('../index');

test('parseReasoningEffort returns the value when it is one of the allowed levels', () => {
  expect(parseReasoningEffort('low')).toBe('low');
  expect(parseReasoningEffort('medium')).toBe('medium');
  expect(parseReasoningEffort('high')).toBe('high');
  expect(parseReasoningEffort('xhigh')).toBe('xhigh');
  expect(parseReasoningEffort('max')).toBe('max');
});

test('parseReasoningEffort returns undefined when given null (flag not passed)', () => {
  expect(parseReasoningEffort(null)).toBeUndefined();
});

test('parseReasoningEffort throws on an unknown value', () => {
  expect(() => parseReasoningEffort('extreme')).toThrow(
    "Invalid --build-reasoning-effort 'extreme'. Must be one of: low, medium, high, xhigh, max"
  );
});
