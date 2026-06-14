'use strict';

const { extractSignal, SignalNotFoundError, SignalParseError } = require('../orchestrator/signal-extractor');

describe('extractSignal -- happy path', () => {
  it('returns parsed signal when valid JSON with matching action exists', () => {
    const text = 'prefix {"action":"handover","summary":"done"} suffix';
    expect(extractSignal(text, 'handover')).toEqual({ action: 'handover', summary: 'done' });
  });

  it('skips non-matching JSON objects and finds the correct one', () => {
    const text = '{"action":"other","x":9} {"action":"handover","x":1}';
    expect(extractSignal(text, 'handover')).toEqual({ action: 'handover', x: 1 });
  });

  it('finds signal when stray close-brace precedes it', () => {
    const text = '} {"action":"handover","x":1}';
    expect(extractSignal(text, 'handover')).toEqual({ action: 'handover', x: 1 });
  });

  it('finds signal when JSON uses space after colon', () => {
    const text = '{"action": "handover", "x": 2}';
    expect(extractSignal(text, 'handover')).toEqual({ action: 'handover', x: 2 });
  });
});

describe('extractSignal -- error cases', () => {
  it('throws SignalNotFoundError when action is absent from text', () => {
    expect(() => extractSignal('no signal here', 'handover'))
      .toThrow(SignalNotFoundError);
  });

  it('SignalNotFoundError carries the action name', () => {
    expect.assertions(2);
    try {
      extractSignal('nothing', 'handover');
    } catch (e) {
      expect(e.action).toBe('handover');
      expect(e.name).toBe('SignalNotFoundError');
    }
  });

  it('throws SignalParseError when JSON around the action is malformed', () => {
    const text = '{"action":"handover" CORRUPT_JSON}';
    expect(() => extractSignal(text, 'handover'))
      .toThrow(SignalParseError);
  });

  it('SignalParseError carries the action name', () => {
    expect.assertions(2);
    try {
      extractSignal('{"action":"handover" BAD}', 'handover');
    } catch (e) {
      expect(e.action).toBe('handover');
      expect(e.name).toBe('SignalParseError');
    }
  });
});
