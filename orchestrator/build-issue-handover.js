'use strict';

const path = require('path');
const handoverProducer = require('./handover-producer');

const REASON_TEXT = {
  stall:               'Build AI stalled (no output progress) and was stopped before finishing.',
  retry_exhausted:     'Build AI exhausted its retries without producing a valid result.',
  auth_error:          'Build AI failed to authenticate with its provider.',
  adapter_error:       'Build AI returned an error result.',
  adapter_failed:      'Build AI could not complete -- the build tool exited with an error.',
  build_no_op:         'Build AI produced no actionable output.',
  unrecognized_signal: 'Build AI emitted a signal the orchestrator did not recognize.',
  invalid_handover:    'Build AI produced a handover that failed validation.'
};

function synthesizeBuildIssueHandover({ runsDir, runId, projectSlug, reason, detail }) {
  const text = REASON_TEXT[reason] || ('Build AI could not complete (' + reason + ').');
  const blocker = text + (detail ? (' Detail: ' + detail) : '');
  const outPath = path.join(runsDir, runId, 'build-issue-' + Date.now() + '.md');

  const envelope = handoverProducer.buildEnvelope({
    runId,
    phaseId: '04',
    fromAgent: 'build-ai',
    toAgent: 'input-ai',
    status: 'RETURNED',
    acceptanceCriteria: [
      { id: 'AC-04-90', description: 'Input AI resolves a Build AI failure and re-dispatches the build.' }
    ],
    blockers: [blocker],
    openQuestions: ['How should the build proceed given the issue above?'],
    confidence: 'low',
    costEstimateUsd: 0
  });

  const body = 'Build AI could not complete and is returning the issue to Input AI.\n\n'
    + text + (detail ? ('\n\nDetail: ' + detail) : '');

  return handoverProducer.writeHandover({ envelope, body, outPath });
}

module.exports = { synthesizeBuildIssueHandover, REASON_TEXT };
