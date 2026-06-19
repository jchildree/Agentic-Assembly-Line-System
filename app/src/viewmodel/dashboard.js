// Q9 dashboard view-model. Pure functions of backend data -- no React, no fetch.
// ESM exports (browser-safe); babel down-compiles to CommonJS for the tests.

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function formatBalance(usd) {
  const n = Number.isFinite(usd) ? usd : 0;
  return '$' + n.toFixed(2);
}

// ADR-022 Q5 dynamic estimate. Prefer the server-provided count; otherwise
// floor(balance / avgRunCost). Guards div-by-zero.
export function runsRemaining({ serverCount, balanceUsd, avgRunCostUsd } = {}) {
  if (Number.isFinite(serverCount)) return serverCount;
  if (!Number.isFinite(avgRunCostUsd) || avgRunCostUsd <= 0) return 0;
  return Math.floor((Number(balanceUsd) || 0) / avgRunCostUsd);
}

const PHASES = [
  { state: 'INPUT_RUNNING', label: 'Input' },
  { state: 'BUILD_RUNNING', label: 'Build' },
  { state: 'QA_RUNNING', label: 'QA' },
  { state: 'UAT_RUNNING', label: 'UAT' },
  { state: 'OWNER_UAT', label: 'UAT' },
];

export function phaseBar(runState) {
  const i = PHASES.findIndex(p => p.state === runState);
  const index = runState === 'OWNER_UAT' ? 3 : (i < 0 ? 0 : Math.min(i, 3));
  const label = (PHASES.find(p => p.state === runState) || PHASES[0]).label;
  return { index, total: 4, label };
}

export function burnDown({ capUsd, spentUsd } = {}) {
  const cap = Number(capUsd) || 0;
  const spent = Number(spentUsd) || 0;
  const remainingUsd = round2(cap - spent);
  const fraction = cap > 0 ? round2(spent / cap) : 0;
  return { spentUsd: round2(spent), remainingUsd, fraction };
}
