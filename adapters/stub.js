function createStub({
  status         = 'OK',
  envelopeStatus = 'READY',
  costUsd        = 0.01,
  failTimes      = 0
} = {}) {
  let calls = 0;
  return {
    async runAgent({ handoverFilePath, runId, agentId }) {
      calls++;
      const effectiveStatus = (calls <= failTimes) ? 'RETRYABLE' : status;
      return {
        reportFilePath: `stub-out/${runId}/${agentId}-handover.md`,
        status: effectiveStatus,
        envelopeStatus,
        costEstimate: { provider: 'stub', usd: costUsd, tokens_in: 100, tokens_out: 50, raw: {} }
      };
    },
    callCount() { return calls; }
  };
}

module.exports = { createStub };
