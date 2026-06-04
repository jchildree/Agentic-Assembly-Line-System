const fs = require('fs');
const path = require('path');

const CHECKPOINT_PREFIX = '[CHECKPOINT]';

function pendingReviewPath(vaultRoot, projectSlug) {
  return path.join(vaultRoot, projectSlug, 'memory', 'qa', 'pending-review.md');
}

function readDelta(vaultRoot, projectSlug) {
  const listPath = pendingReviewPath(vaultRoot, projectSlug);
  if (!fs.existsSync(listPath)) return [];

  const lines = fs.readFileSync(listPath, 'utf8').split('\n');
  let lastCheckpoint = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(CHECKPOINT_PREFIX)) lastCheckpoint = i;
  }

  return lines
    .slice(lastCheckpoint + 1)
    .filter(l => l.trim().startsWith('-'));
}

function writeCheckpoint(vaultRoot, projectSlug, runId) {
  const listPath = pendingReviewPath(vaultRoot, projectSlug);
  fs.mkdirSync(path.dirname(listPath), { recursive: true });
  const marker = `${CHECKPOINT_PREFIX} run=${runId} at=${new Date().toISOString()}\n`;
  fs.appendFileSync(listPath, marker, 'utf8');
}

function appendEntry(vaultRoot, projectSlug, entry) {
  const listPath = pendingReviewPath(vaultRoot, projectSlug);
  fs.mkdirSync(path.dirname(listPath), { recursive: true });
  const line = `- ${new Date().toISOString()} | ${entry}\n`;
  fs.appendFileSync(listPath, line, 'utf8');
}

module.exports = { readDelta, writeCheckpoint, appendEntry };
