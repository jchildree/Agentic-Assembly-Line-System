// Ouroboros console view-model. Pure functions of run/ledger data -- no React,
// no fetch. ESM exports (browser-safe); babel down-compiles to CJS for tests.

export const STAGES = ['input', 'build', 'qa', 'uat', 'owner', 'complete'];
export const LABELS = ['Input', 'Build', 'QA', 'UAT', 'Owner', 'Done'];
export const STATE_NAMES = ['INPUT_RUNNING', 'BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING', 'OWNER_UAT', 'PHASE_COMPLETE'];
export const LANE_COLORS = {
  input: '#00D4FF',
  build: '#39B549',
  qa: '#9B6BE7',
  uat: '#FFB300',
  owner: '#1E9AFF',
  orchestrator: '#8A8AB0',
  complete: '#39B549',
};

const NODE_ORDER = { orchestrator: -1, input: 0, build: 1, qa: 2, uat: 3, owner: 4 };

export function stageIndexFromState(stateName) {
  return STATE_NAMES.indexOf(stateName);
}

export function effectiveIdx(liveState, manualIdx) {
  if (Number.isInteger(manualIdx)) return manualIdx;
  const i = stageIndexFromState(liveState);
  return i >= 0 ? i : 0;
}

export function stateColor(idx) {
  return idx >= 5 ? '#39B549' : LANE_COLORS[STAGES[idx]];
}

export function nodeFlags(idx) {
  const flags = {};
  for (const [key, order] of Object.entries(NODE_ORDER)) {
    flags[key] = {
      active: order === idx,
      done: key !== 'orchestrator' && order < idx && order >= 0,
    };
  }
  return flags;
}

export function scrubStops(idx) {
  return STAGES.map((key, i) => {
    const done = i < idx;
    const act = i === idx;
    const c = i >= 5 ? '#39B549' : LANE_COLORS[key];
    return {
      label: LABELS[i],
      index: i,
      dot: act || done ? c : '#12141F',
      ring: act ? '#FFFFFF' : (done ? c : '#2A2C40'),
      glow: act ? '0 0 10px ' + c : 'none',
      txt: act ? c : (done ? '#B9B9CC' : '#55576E'),
    };
  });
}

export function inspectorSelection(selected, idx) {
  return selected || (idx >= 5 ? 'vault' : STAGES[idx]);
}

export function railItems(module, railDef) {
  return railDef.map(r => ({
    ...r,
    active: module === r.id,
    tint: module === r.id ? r.tint : '#7E7E9E',
  }));
}

export function capPct(totalUsd, capUsd) {
  const cap = Number(capUsd) || 0;
  if (cap <= 0) return '0%';
  const pct = Math.min(100, Math.max(0, ((Number(totalUsd) || 0) / cap) * 100));
  return Math.round(pct) + '%';
}

export function laneBars(laneTotals = {}) {
  const max = Math.max(0, ...Object.values(laneTotals));
  const bars = {};
  for (const [lane, usd] of Object.entries(laneTotals)) {
    const pct = max > 0 ? Math.max(2, Math.round((usd / max) * 100)) : 2;
    bars[lane] = { usd: (Number(usd) || 0).toFixed(4), bar: pct + '%' };
  }
  return bars;
}

export function costStats(ledgerEntries = []) {
  const stats = { totalUsd: 0, cacheSavedUsd: 0, laneTotals: {} };
  for (const e of ledgerEntries) {
    stats.totalUsd += Number(e && e.totalUsd) || 0;
    stats.cacheSavedUsd += Number(e && e.cacheSavingsUsd) || 0;
    for (const [lane, usd] of Object.entries((e && e.lanes) || {})) {
      stats.laneTotals[lane] = (stats.laneTotals[lane] || 0) + (Number(usd) || 0);
    }
  }
  return stats;
}

function logLineColor(line) {
  if (line.startsWith('[AAL]')) return '#39B549';
  if (line.startsWith('[acl]')) return '#4FB87A';
  if (line.startsWith('[cost]')) return '#6B6B8A';
  if (/error/i.test(line)) return '#FF6060';
  return '#8A8AB0';
}

export function logTailFromLogs(logs = [], n = 5) {
  return logs.slice(-n).map(text => ({ text, color: logLineColor(text) }));
}

export function fileRowsFromTree(entries = []) {
  return entries.map(e => {
    if (e.type === 'dir') return { label: e.path, meta: 'dir', color: '#FFB300', fullPath: e.path, type: e.type };
    if (/\.md$/i.test(e.path)) return { label: e.path, meta: 'envelope', color: '#00D4FF', fullPath: e.path, type: e.type };
    return { label: e.path, meta: 'file', color: '#39B549', fullPath: e.path, type: e.type };
  });
}

export function playNextIdx(idx) {
  return (idx + 1) % 6;
}

export function playPrevIdx(idx) {
  return (idx + 5) % 6;
}

export function agentLiveStatus(agentId, idx, running) {
  if (agentId === 'vault') return 'ACL-GATED';
  if (agentId === 'orchestrator') return running ? 'DISPATCHING' : 'IDLE';
  const flags = nodeFlags(idx)[agentId];
  if (!flags) return 'IDLE';
  if (flags.done) return 'DONE';
  if (flags.active) return running ? 'RUNNING' : 'SCRUB';
  return 'IDLE';
}

export function botCards(defs, idx, running, laneTotals = {}) {
  return defs.map(d => ({
    ...d,
    status: agentLiveStatus(d.key, idx, running),
    cost: '$' + (Number(laneTotals[d.key]) || 0).toFixed(4),
  }));
}
