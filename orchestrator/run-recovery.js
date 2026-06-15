'use strict';

const { writeSnapshot, readSnapshot } = require('./snapshot');

function saveFailure(runsDir, runId, { state, envelopePath, costReport, reason }) {
  writeSnapshot(runsDir, runId, {
    state,
    envelopePath,
    totalCostUsd: costReport ? costReport.total_usd : 0,
    reason
  });
}

function saveCheckpoint(runsDir, runId, { state, envelopePath, costReport }) {
  writeSnapshot(runsDir, runId, {
    state,
    envelopePath,
    totalCostUsd: costReport ? costReport.total_usd : 0,
    reason: 'returned'
  });
}

function loadSnapshot(runsDir, runId) {
  const snap = readSnapshot(runsDir, runId);
  if (!snap) throw new Error(
    `No snapshot found for run: ${runId}. ` +
    `The run may have completed normally or was interrupted before a checkpoint was saved. ` +
    `Check runs/${runId}/agent-invocations.jsonl for the last known state.`
  );
  return snap;
}

module.exports = { saveFailure, saveCheckpoint, loadSnapshot };
