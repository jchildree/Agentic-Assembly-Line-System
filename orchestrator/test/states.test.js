const { advance, STATES, TERMINAL } = require('../states');

test('INIT + start => INPUT_RUNNING', () => {
  expect(advance('INIT', 'start')).toBe('INPUT_RUNNING');
});

test('INPUT_RUNNING + ok => INPUT_COMPLETE', () => {
  expect(advance('INPUT_RUNNING', 'ok')).toBe('INPUT_COMPLETE');
});

test('INPUT_COMPLETE + next => BUILD_RUNNING', () => {
  expect(advance('INPUT_COMPLETE', 'next')).toBe('BUILD_RUNNING');
});

test('BUILD_RUNNING + ok => BUILD_COMPLETE', () => {
  expect(advance('BUILD_RUNNING', 'ok')).toBe('BUILD_COMPLETE');
});

test('BUILD_COMPLETE + next => QA_RUNNING', () => {
  expect(advance('BUILD_COMPLETE', 'next')).toBe('QA_RUNNING');
});

test('QA_RUNNING + ok => QA_COMPLETE', () => {
  expect(advance('QA_RUNNING', 'ok')).toBe('QA_COMPLETE');
});

test('QA_RUNNING + returned => INPUT_RUNNING (QA reject loop)', () => {
  expect(advance('QA_RUNNING', 'returned')).toBe('INPUT_RUNNING');
});

test('QA_COMPLETE + next => UAT_RUNNING', () => {
  expect(advance('QA_COMPLETE', 'next')).toBe('UAT_RUNNING');
});

test('UAT_PACKAGED + next => OWNER_UAT', () => {
  expect(advance('UAT_PACKAGED', 'next')).toBe('OWNER_UAT');
});

test('OWNER_UAT + pass => PHASE_COMPLETE', () => {
  expect(advance('OWNER_UAT', 'pass')).toBe('PHASE_COMPLETE');
});

test('OWNER_UAT + fail => INPUT_RUNNING', () => {
  expect(advance('OWNER_UAT', 'fail')).toBe('INPUT_RUNNING');
});

test('INPUT_RUNNING + cap => ABORTED', () => {
  expect(advance('INPUT_RUNNING', 'cap')).toBe('ABORTED');
});

test('BUILD_RUNNING + error => INPUT_RUNNING (build never aborts)', () => {
  expect(advance('BUILD_RUNNING', 'error')).toBe('INPUT_RUNNING');
});

test('BUILD_RUNNING has no transition that reaches ABORTED via error', () => {
  const { TRANSITIONS } = require('../states');
  expect(TRANSITIONS.BUILD_RUNNING.error).toBe('INPUT_RUNNING');
});

test('QA_RUNNING + cap => ABORTED', () => {
  expect(advance('QA_RUNNING', 'cap')).toBe('ABORTED');
});

test('PHASE_COMPLETE is terminal -- advance throws', () => {
  expect(() => advance('PHASE_COMPLETE', 'next')).toThrow('terminal');
});

test('ABORTED is terminal -- advance throws', () => {
  expect(() => advance('ABORTED', 'resume')).toThrow('terminal');
});

test('unknown event throws', () => {
  expect(() => advance('INPUT_RUNNING', 'banana')).toThrow('no transition');
});

test('TERMINAL set contains PHASE_COMPLETE and ABORTED', () => {
  expect(TERMINAL.has('PHASE_COMPLETE')).toBe(true);
  expect(TERMINAL.has('ABORTED')).toBe(true);
  expect(TERMINAL.has('INPUT_RUNNING')).toBe(false);
});

test('UAT_RUNNING + ok => UAT_PACKAGED', () => {
  expect(advance('UAT_RUNNING', 'ok')).toBe('UAT_PACKAGED');
});

test('UAT_RUNNING + error => ABORTED', () => {
  expect(advance('UAT_RUNNING', 'error')).toBe('ABORTED');
});

test('UAT_RUNNING + cap => ABORTED', () => {
  expect(advance('UAT_RUNNING', 'cap')).toBe('ABORTED');
});

test('UAT_RUNNING is in RUNNING_STATES', () => {
  const { RUNNING_STATES } = require('../states');
  expect(RUNNING_STATES.has('UAT_RUNNING')).toBe(true);
});

test('BUILD_RUNNING + returned -> INPUT_RUNNING', () => {
  expect(advance('BUILD_RUNNING', 'returned')).toBe('INPUT_RUNNING');
});

test('routing: build-ai RETURNED advances to INPUT_RUNNING', () => {
  function calcEvent(agentId, envelopeStatus) {
    return (envelopeStatus === 'RETURNED' && (agentId === 'qa-ai' || agentId === 'build-ai'))
      ? 'returned'
      : 'ok';
  }
  expect(calcEvent('build-ai', 'RETURNED')).toBe('returned');
  expect(advance('BUILD_RUNNING', 'returned')).toBe('INPUT_RUNNING');
  expect(calcEvent('qa-ai', 'RETURNED')).toBe('returned');
  expect(advance('QA_RUNNING', 'returned')).toBe('INPUT_RUNNING');
  expect(calcEvent('build-ai', 'READY')).toBe('ok');
});

const { envelopeRoutesToQa } = require('../media-classify');

function routeFromInputComplete(envelope) {
  return envelopeRoutesToQa(envelope) ? 'QA_RUNNING' : advance('INPUT_COMPLETE', 'next');
}

describe('media request routing decision', () => {
  test('keyword media envelope (no product_type) routes to QA_RUNNING', () => {
    const envelope = {
      acceptance_criteria: [{ id: 'AC-03-01', description: 'Generate a new gif for onboarding' }]
    };
    expect(routeFromInputComplete(envelope)).toBe('QA_RUNNING');
  });

  test('non-media envelope (no product_type) routes to BUILD_RUNNING', () => {
    const envelope = {
      acceptance_criteria: [{ id: 'AC-03-01', description: 'Fix the retry button bug' }]
    };
    expect(routeFromInputComplete(envelope)).toBe('BUILD_RUNNING');
  });
});

describe('product_type routing decision', () => {
  test('image and gif route to QA_RUNNING', () => {
    expect(routeFromInputComplete({ product_type: 'image' })).toBe('QA_RUNNING');
    expect(routeFromInputComplete({ product_type: 'gif' })).toBe('QA_RUNNING');
  });

  test('software, research_paper, architecture route to BUILD_RUNNING', () => {
    expect(routeFromInputComplete({ product_type: 'software' })).toBe('BUILD_RUNNING');
    expect(routeFromInputComplete({ product_type: 'research_paper' })).toBe('BUILD_RUNNING');
    expect(routeFromInputComplete({ product_type: 'architecture' })).toBe('BUILD_RUNNING');
  });

  test('product_type takes precedence over acceptance_criteria keywords', () => {
    const envelope = {
      product_type: 'research_paper',
      acceptance_criteria: [{ id: 'AC-03-01', description: 'Include an image of the cover page' }]
    };
    expect(routeFromInputComplete(envelope)).toBe('BUILD_RUNNING');
  });
});

test('running states + auth => ABORTED (resumable pause)', () => {
  expect(advance('INPUT_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('BUILD_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('QA_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('UAT_RUNNING', 'auth')).toBe('ABORTED');
});
