'use strict';

const SEP = ':';

function assertSegment(value, name) {
  if (typeof value !== 'string' || value.length === 0 || value.includes(SEP)) {
    throw new Error(`${name} must be a non-empty string without ':'`);
  }
}

function buildDebitIdemKey({ runId, phase, ordinal } = {}) {
  assertSegment(runId, 'runId');
  assertSegment(phase, 'phase');
  if (!Number.isInteger(ordinal) || ordinal < 1) {
    throw new Error('ordinal must be an integer >= 1');
  }
  return [runId, phase, String(ordinal)].join(SEP);
}

function nextDebitOrdinal(debitRows, runId, phase) {
  assertSegment(runId, 'runId');
  assertSegment(phase, 'phase');
  const prefix = runId + SEP + phase + SEP;
  let max = 0;
  for (const row of debitRows) {
    if (!row || row.kind !== 'debit' || typeof row.idem_key !== 'string') continue;
    if (!row.idem_key.startsWith(prefix)) continue;
    const n = Number(row.idem_key.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

// On a resumed run the phase that paused after its debit is re-executed. Reuse
// the key of the run's most recent debit when it belongs to this phase, so the
// replay is a no-op and the tenant is not charged twice for the same phase.
function lastDebitOrdinalIfPhase(debitRows, runId, phase) {
  assertSegment(runId, 'runId');
  assertSegment(phase, 'phase');
  const prefix = runId + SEP + phase + SEP;
  let last = null;
  for (const row of debitRows) {
    if (row && row.kind === 'debit' && typeof row.idem_key === 'string' && row.idem_key.startsWith(runId + SEP)) {
      last = row;
    }
  }
  if (!last || !last.idem_key.startsWith(prefix)) return null;
  const n = Number(last.idem_key.slice(prefix.length));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

module.exports = { buildDebitIdemKey, nextDebitOrdinal, lastDebitOrdinalIfPhase };
