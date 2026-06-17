const { SIGNALS, hasSignal } = require('../signals');

test('QA_AI.IMAGE signal exists and is detectable', () => {
  expect(SIGNALS.QA_AI.IMAGE).toBe('qa-image');
  expect(hasSignal('{"action":"qa-image","prompt":"a cat"}', SIGNALS.QA_AI.IMAGE)).toBe(true);
  expect(hasSignal('{"action":"qa-approved"}', SIGNALS.QA_AI.IMAGE)).toBe(false);
});
