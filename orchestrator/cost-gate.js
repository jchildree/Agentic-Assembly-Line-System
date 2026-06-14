'use strict';

const { CostTracker } = require('./cost-tracker');

class CostGate {
  constructor(capUsd, resumeCostUsd = 0) {
    this._tracker = new CostTracker(capUsd);
    if (resumeCostUsd > 0) this._tracker.addRaw('_preabort', resumeCostUsd);
  }

  overCap() { return this._tracker.overCap(); }

  record(agentId, estimate) { return this._tracker.add(agentId, estimate); }

  report() { return this._tracker.report(); }
}

module.exports = { CostGate };
