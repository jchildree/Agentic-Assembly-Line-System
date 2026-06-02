const fs = require('fs');
const path = require('path');

const ZONE_RULES = {
  'input-ai': {
    docs:    (slug) => `${slug}/docs/`,
    queries: (slug) => `${slug}/queries/`,
    memory:  (slug) => `${slug}/memory/input/`
  },
  'build-ai': {
    docs:    (slug) => `${slug}/docs/`,
    queries: (slug) => `${slug}/queries/`,
    memory:  (slug) => `${slug}/memory/build/`
  },
  'qa-ai': {
    docs:    (slug) => `${slug}/docs/`,
    memory:  (slug) => `${slug}/memory/qa/`
  },
  'sorter': {
    docs:    (slug) => `${slug}/docs/`,
    memory:  (slug) => `${slug}/memory/input/`
  }
};

function classify(filename) {
  if (/req-\d+|requirement|feature|user.stor/i.test(filename)) return 'docs';
  if (/question|query|clarif/i.test(filename)) return 'queries';
  return 'memory';
}

function route({ agentId, projectSlug, filename, content = '' }) {
  const zones = ZONE_RULES[agentId];
  if (!zones) throw new Error(`Unknown agent: ${agentId}`);
  const zoneKey = classify(filename);
  const zoneFn = zones[zoneKey] || zones['memory'];
  return zoneFn(projectSlug);
}

function appendToPendingReview(vaultRoot, projectSlug, entry) {
  const listPath = path.join(vaultRoot, projectSlug, 'memory', 'qa', 'pending-review.md');
  fs.mkdirSync(path.dirname(listPath), { recursive: true });
  const line = `- ${new Date().toISOString()} | ${entry}\n`;
  fs.appendFileSync(listPath, line, 'utf8');
}

module.exports = { route, appendToPendingReview };
