'use strict';

const SIGNALS = {
  INPUT_AI: {
    HANDOVER: 'handover'
  },
  BUILD_AI: {
    COMPLETE: 'complete',
    BLOCK:    'block'
  },
  QA_AI: {
    APPROVED:  'qa-approved',
    BLOCK:     'qa-block',
    QUESTIONS: 'qa-questions',
    FIX:       'qa-fix',
    IMAGE:     'qa-image'
  }
};

function detector(action) {
  return `"action":"${action}"`;
}

function hasSignal(text, action) {
  return new RegExp('"action"\\s*:\\s*"' + action + '"').test(text);
}

module.exports = { SIGNALS, detector, hasSignal };
