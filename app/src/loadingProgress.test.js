const { STAGES, stageIndex, getLoadingPercent, getSpinDurationMs } = require('./loadingProgress');

describe('stageIndex', () => {
  test('finds known stage index', () => {
    expect(stageIndex('BUILD_RUNNING')).toBe(1);
  });

  test('returns -1 for unknown stage', () => {
    expect(stageIndex('NOPE')).toBe(-1);
  });

  test('returns -1 for null', () => {
    expect(stageIndex(null)).toBe(-1);
  });
});

describe('getLoadingPercent', () => {
  test('null stage is 0%', () => {
    expect(getLoadingPercent(null)).toBe(0);
  });

  test('first stage is 0%', () => {
    expect(getLoadingPercent('INPUT_RUNNING')).toBe(0);
  });

  test('last stage is 100%', () => {
    expect(getLoadingPercent('PHASE_COMPLETE')).toBe(100);
  });

  test('mid stage is proportional', () => {
    expect(getLoadingPercent('QA_RUNNING')).toBe(40);
  });

  test('unknown stage is 0%', () => {
    expect(getLoadingPercent('GARBAGE')).toBe(0);
  });
});

describe('getSpinDurationMs', () => {
  test('0% spins slowest (1400ms)', () => {
    expect(getSpinDurationMs(0)).toBe(1400);
  });

  test('100% spins fastest (300ms)', () => {
    expect(getSpinDurationMs(100)).toBe(300);
  });

  test('50% is halfway between', () => {
    expect(getSpinDurationMs(50)).toBe(850);
  });
});
