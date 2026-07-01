'use strict';
const fs = require('fs');
const { readSnapshot } = require('../orchestrator/snapshot');

// ponytail: flat runs dir, single-tenant assumption.
// Per-tenant scoping requires a schema change -- document, don't block.
function listRunsFromDir(runsDir) {
  if (!fs.existsSync(runsDir)) return [];
  return fs.readdirSync(runsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => {
      const snap = readSnapshot(runsDir, d.name);
      const entry = { runId: d.name, state: snap ? snap.state : null };
      if (snap && Number.isFinite(snap.totalCostUsd)) entry.totalUsd = snap.totalCostUsd;
      return entry;
    });
}

module.exports = { listRunsFromDir };
