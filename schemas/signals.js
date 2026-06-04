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
    QUESTIONS: 'qa-questions'
  }
};

function detector(action) {
  return `"action":"${action}"`;
}

module.exports = { SIGNALS, detector };
