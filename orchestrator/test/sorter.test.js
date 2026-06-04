const { route } = require('../sorter');

test('input-ai requirement file routes to docs zone', () => {
  const zone = route({ agentId: 'input-ai', projectSlug: 'proj', filename: 'req-001-features.md', content: '' });
  expect(zone).toBe('proj/docs/');
});

test('input-ai non-doc file routes to input memory zone', () => {
  const zone = route({ agentId: 'input-ai', projectSlug: 'proj', filename: 'notes.md', content: '' });
  expect(zone).toBe('proj/memory/input/');
});

test('input-ai question file routes to queries zone', () => {
  const zone = route({ agentId: 'input-ai', projectSlug: 'proj', filename: 'clarifications.md', content: '' });
  expect(zone).toBe('proj/queries/');
});

test('qa-ai file routes to qa memory zone', () => {
  const zone = route({ agentId: 'qa-ai', projectSlug: 'proj', filename: 'notes.md', content: '' });
  expect(zone).toBe('proj/memory/qa/');
});

test('build-ai file routes to build memory zone', () => {
  const zone = route({ agentId: 'build-ai', projectSlug: 'proj', filename: 'notes.md', content: '' });
  expect(zone).toBe('proj/memory/build/');
});

test('uat-create doc file routes to docs zone', () => {
  const zone = route({ agentId: 'uat-create', projectSlug: 'proj', filename: 'req-001-features.md', content: '' });
  expect(zone).toBe('proj/docs/');
});

test('uat-create non-doc file routes to uat memory zone', () => {
  const zone = route({ agentId: 'uat-create', projectSlug: 'proj', filename: 'notes.md', content: '' });
  expect(zone).toBe('proj/memory/uat/');
});

test('uat-create queries-classified file routes to uat memory zone', () => {
  const zone = route({ agentId: 'uat-create', projectSlug: 'proj', filename: 'clarifications.md', content: '' });
  expect(zone).toBe('proj/memory/uat/');
});

test('unknown agent throws', () => {
  expect(() => route({ agentId: 'unknown-ai', projectSlug: 'proj', filename: 'f.md', content: '' })).toThrow('Unknown agent');
});
