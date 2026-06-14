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

function loadSnapshot(runsDir, runId) {
  const snap = readSnapshot(runsDir, runId);
  if (!snap) throw new Error(`No snapshot found for run: ${runId}`);
  return snap;
}

module.exports = { saveFailure, loadSnapshot };
