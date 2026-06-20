const {
  LOADERS,
  LOADER_IDS,
  DEFAULT_LOADER_ID,
  isValidLoaderId,
  normalizeLoaderId,
} = require('./loaderRegistry');

describe('LOADERS registry', () => {
  test('has exactly 20 loaders', () => {
    expect(LOADERS).toHaveLength(20);
  });

  test('every id matches lNN and is unique', () => {
    const ids = LOADERS.map(l => l.id);
    ids.forEach(id => expect(id).toMatch(/^l\d{2}$/));
    expect(new Set(ids).size).toBe(20);
  });

  test('every loader has a non-empty label', () => {
    LOADERS.forEach(l => expect(typeof l.label === 'string' && l.label.length > 0).toBe(true));
  });

  test('LOADER_IDS mirrors LOADERS order', () => {
    expect(LOADER_IDS).toEqual(LOADERS.map(l => l.id));
  });

  test('DEFAULT_LOADER_ID is a valid id', () => {
    expect(LOADER_IDS).toContain(DEFAULT_LOADER_ID);
  });
});

describe('isValidLoaderId', () => {
  test('true for a known id', () => { expect(isValidLoaderId('l01')).toBe(true); });
  test('false for an unknown id', () => { expect(isValidLoaderId('l21')).toBe(false); });
  test('false for null/undefined/non-string', () => {
    expect(isValidLoaderId(null)).toBe(false);
    expect(isValidLoaderId(undefined)).toBe(false);
    expect(isValidLoaderId(7)).toBe(false);
  });
});

describe('normalizeLoaderId', () => {
  test('returns a valid id unchanged', () => { expect(normalizeLoaderId('l07')).toBe('l07'); });
  test('falls back to default for an invalid id', () => {
    expect(normalizeLoaderId('nope')).toBe(DEFAULT_LOADER_ID);
    expect(normalizeLoaderId(undefined)).toBe(DEFAULT_LOADER_ID);
  });
});
