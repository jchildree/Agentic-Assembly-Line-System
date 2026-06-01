class AclGuard {
  constructor(limit) {
    this._limit = limit || 3;
    this._counts = {};
    this._halted = new Set();
  }

  record(agentId) {
    this._counts[agentId] = (this._counts[agentId] || 0) + 1;
    if (this._counts[agentId] >= this._limit) this._halted.add(agentId);
    return { count: this._counts[agentId], halted: this._halted.has(agentId) };
  }

  isHalted(agentId) { return this._halted.has(agentId); }

  counts() { return { ...this._counts }; }
}

module.exports = { AclGuard };
