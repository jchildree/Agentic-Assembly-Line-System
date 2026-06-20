const STATES = {
  INIT:           'INIT',
  INPUT_RUNNING:  'INPUT_RUNNING',
  INPUT_COMPLETE: 'INPUT_COMPLETE',
  BUILD_RUNNING:  'BUILD_RUNNING',
  BUILD_COMPLETE: 'BUILD_COMPLETE',
  QA_RUNNING:     'QA_RUNNING',
  QA_COMPLETE:    'QA_COMPLETE',
  UAT_RUNNING:    'UAT_RUNNING',
  UAT_PACKAGED:   'UAT_PACKAGED',
  OWNER_UAT:      'OWNER_UAT',
  PHASE_COMPLETE: 'PHASE_COMPLETE',
  ABORTED:        'ABORTED'
};

const TRANSITIONS = {
  INIT:           { start: 'INPUT_RUNNING' },
  INPUT_RUNNING:  { ok: 'INPUT_COMPLETE',  error: 'ABORTED',  cap: 'ABORTED', auth: 'ABORTED' },
  INPUT_COMPLETE: { next: 'BUILD_RUNNING' },
  BUILD_RUNNING:  { ok: 'BUILD_COMPLETE', returned: 'INPUT_RUNNING', error: 'INPUT_RUNNING', cap: 'ABORTED', auth: 'ABORTED' },
  BUILD_COMPLETE: { next: 'QA_RUNNING' },
  QA_RUNNING:     { ok: 'QA_COMPLETE', returned: 'INPUT_RUNNING', error: 'ABORTED', cap: 'ABORTED', auth: 'ABORTED' },
  QA_COMPLETE:    { next: 'UAT_RUNNING' },
  UAT_RUNNING:    { ok: 'UAT_PACKAGED', error: 'ABORTED', cap: 'ABORTED', auth: 'ABORTED' },
  UAT_PACKAGED:   { next: 'OWNER_UAT' },
  OWNER_UAT:      { pass: 'PHASE_COMPLETE', fail: 'INPUT_RUNNING' }
};

const TERMINAL = new Set(['PHASE_COMPLETE', 'ABORTED']);

const RUNNING_STATES = new Set(['INPUT_RUNNING', 'BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING']);

function advance(state, event) {
  if (TERMINAL.has(state)) throw new Error(`terminal state: ${state}`);
  const t = TRANSITIONS[state];
  if (!t) throw new Error(`no transitions from: ${state}`);
  const next = t[event];
  if (!next) throw new Error(`no transition: ${state} + ${event}`);
  return next;
}

module.exports = { STATES, TRANSITIONS, TERMINAL, RUNNING_STATES, advance };
