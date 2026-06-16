const { isMediaGenerationRequest } = require('../media-classify');

describe('isMediaGenerationRequest', () => {
  test('matches "image" requests', () => {
    expect(isMediaGenerationRequest('Generate a banner image for the homepage')).toBe(true);
  });

  test('matches "gif" requests', () => {
    expect(isMediaGenerationRequest('Create an animated gif of the logo spinning')).toBe(true);
  });

  test('matches "icon" and "illustration"', () => {
    expect(isMediaGenerationRequest('Design an icon set and one illustration for the docs')).toBe(true);
  });

  test('does not match plain feature work', () => {
    expect(isMediaGenerationRequest('Add a retry button to the failed-run panel')).toBe(false);
  });

  test('is case-insensitive', () => {
    expect(isMediaGenerationRequest('Need a GIF for the loading screen')).toBe(true);
  });

  test('handles null/empty input', () => {
    expect(isMediaGenerationRequest(null)).toBe(false);
    expect(isMediaGenerationRequest('')).toBe(false);
  });

  test('envelope wrapper reads acceptance_criteria descriptions', () => {
    const { envelopeRequestsMedia } = require('../media-classify');
    const envelope = {
      acceptance_criteria: [
        { id: 'AC-03-01', description: 'Ship a new GIF for the splash screen.' }
      ]
    };
    expect(envelopeRequestsMedia(envelope)).toBe(true);
  });

  test('envelope wrapper returns false with no matching criteria', () => {
    const { envelopeRequestsMedia } = require('../media-classify');
    const envelope = {
      acceptance_criteria: [
        { id: 'AC-03-01', description: 'Fix the retry button bug.' }
      ]
    };
    expect(envelopeRequestsMedia(envelope)).toBe(false);
  });
});
