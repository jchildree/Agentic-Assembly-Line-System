const { AclGuard } = require('../acl-guard');

test('records violations without halting below limit', () => {
  const g = new AclGuard(3);
  expect(g.record('input-ai').halted).toBe(false);
  expect(g.record('input-ai').halted).toBe(false);
  expect(g.isHalted('input-ai')).toBe(false);
});

test('halts agent on third violation', () => {
  const g = new AclGuard(3);
  g.record('build-ai');
  g.record('build-ai');
  const { halted } = g.record('build-ai');
  expect(halted).toBe(true);
  expect(g.isHalted('build-ai')).toBe(true);
});

test('violations are per-agent -- one agent halt does not affect another', () => {
  const g = new AclGuard(3);
  g.record('input-ai');
  g.record('input-ai');
  g.record('input-ai');
  expect(g.isHalted('build-ai')).toBe(false);
});

test('counts() returns snapshot', () => {
  const g = new AclGuard(3);
  g.record('qa-ai');
  g.record('qa-ai');
  expect(g.counts()['qa-ai']).toBe(2);
});

test('custom limit respected', () => {
  const g = new AclGuard(1);
  expect(g.record('input-ai').halted).toBe(true);
});
