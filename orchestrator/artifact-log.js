'use strict';

const fs = require('fs');
const path = require('path');

function pendingReviewPath(vaultRoot, projectSlug) {
  return path.join(vaultRoot, projectSlug, 'memory', 'qa', 'pending-review.md');
}

function appendEntry(vaultRoot, projectSlug, entry) {
  const listPath = pendingReviewPath(vaultRoot, projectSlug);
  fs.mkdirSync(path.dirname(listPath), { recursive: true });
  const line = `- ${new Date().toISOString()} | ${entry}\n`;
  fs.appendFileSync(listPath, line, 'utf8');
}

module.exports = { appendEntry, pendingReviewPath };
