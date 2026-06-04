const { appendEntry } = require('./staging-list');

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
    queries: (slug) => `${slug}/memory/qa/`,
    memory:  (slug) => `${slug}/memory/qa/`
  },
  'uat-create': {
    docs:    (slug) => `${slug}/docs/`,
    queries: (slug) => `${slug}/memory/uat/`,
    memory:  (slug) => `${slug}/memory/uat/`
  },
  'sorter': {
    docs:    (slug) => `${slug}/docs/`,
    queries: (slug) => `${slug}/memory/input/`,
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
  const zoneFn = zones[zoneKey];
  if (!zoneFn) throw new Error(`No zone '${zoneKey}' for agent: ${agentId}`);
  return zoneFn(projectSlug);
}

function appendToPendingReview(vaultRoot, projectSlug, entry) {
  appendEntry(vaultRoot, projectSlug, entry);
}

module.exports = { route, appendToPendingReview };
