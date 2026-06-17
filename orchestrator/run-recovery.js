'use strict';

const fs = require('fs');
const path = require('path');
const { writeSnapshot, readSnapshot } = require('./snapshot');

function readFinalState(runsDir, runId) {
  const p = path.join(runsDir, runId, 'cost-report.json');
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')).finalState || null;
  } catch {
    return null;
  }
}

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
  if (!snap) {
    const finalState = readFinalState(runsDir, runId);
    if (finalState) throw new Error(
      `Run ${runId} already completed (finalState: ${finalState}). Nothing to resume. ` +
      `Snapshots are only written on cost-cap pause or loopback.`
    );
    throw new Error(
      `No snapshot found for run: ${runId}. ` +
      `The run may have completed normally or was interrupted before a checkpoint was saved. ` +
      `Check runs/${runId}/agent-invocations.jsonl for the last known state.`
    );
  }
  return snap;
}

module.exports = { saveFailure, saveCheckpoint, loadSnapshot };
