'use strict';

class SignalNotFoundError extends Error {
  constructor(action) {
    super(`Signal not found in response: action="${action}"`);
    this.name = 'SignalNotFoundError';
    this.action = action;
  }
}

class SignalParseError extends Error {
  constructor(action, detail) {
    super(`Signal JSON malformed: action="${action}" -- ${detail}`);
    this.name = 'SignalParseError';
    this.action = action;
  }
}

function extractSignal(text, action) {
  const marker = `"action":"${action}"`;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = text.slice(start, i + 1);
        if (candidate.includes(marker)) {
          try {
            const parsed = JSON.parse(candidate);
            if (parsed.action === action) return parsed;
          } catch (err) {
            throw new SignalParseError(action, err.message);
          }
        }
        start = -1;
      }
    }
  }

  throw new SignalNotFoundError(action);
}

module.exports = { extractSignal, SignalNotFoundError, SignalParseError };
