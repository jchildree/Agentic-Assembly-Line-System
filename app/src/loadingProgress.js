const STAGES = [
  { id: 'INPUT_RUNNING',  label: 'Input AI' },
  { id: 'BUILD_RUNNING',  label: 'Build AI' },
  { id: 'QA_RUNNING',     label: 'QA AI' },
  { id: 'UAT_RUNNING',    label: 'UAT Create' },
  { id: 'OWNER_UAT',      label: 'Owner UAT' },
  { id: 'PHASE_COMPLETE', label: 'Complete' },
];

function stageIndex(id) {
  if (!id) return -1;
  return STAGES.findIndex(s => s.id === id);
}

function getLoadingPercent(stageId) {
  const idx = stageIndex(stageId);
  if (idx < 0) return 0;
  return Math.round((idx / (STAGES.length - 1)) * 100);
}

const SPIN_MS_SLOW = 1400;
const SPIN_MS_FAST = 300;

function getSpinDurationMs(percent) {
  const clamped = Math.max(0, Math.min(100, percent));
  return Math.round(SPIN_MS_SLOW - (clamped / 100) * (SPIN_MS_SLOW - SPIN_MS_FAST));
}

module.exports = { STAGES, stageIndex, getLoadingPercent, getSpinDurationMs };
