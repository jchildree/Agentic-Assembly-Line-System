const { parseArgs, COMMANDS } = require('../index');

test('parseArgs extracts start command', () => {
  const { command, opts } = parseArgs(['node', 'cli', 'start', '--run-id', 'r001', '--cap', '10']);
  expect(command).toBe('start');
  expect(opts['run-id']).toBe('r001');
  expect(opts['cap']).toBe('10');
});

test('parseArgs extracts uat-pass command', () => {
  const { command, opts } = parseArgs(['node', 'cli', 'uat-pass', '--run-id', 'r002']);
  expect(command).toBe('uat-pass');
  expect(opts['run-id']).toBe('r002');
});

test('parseArgs extracts resume command', () => {
  const { command, opts } = parseArgs(['node', 'cli', 'resume', '--run-id', 'r003', '--cap', '50']);
  expect(command).toBe('resume');
  expect(opts['cap']).toBe('50');
});

test('parseArgs throws on unknown command', () => {
  expect(() => parseArgs(['node', 'cli', 'explode'])).toThrow('Unknown command');
});

test('COMMANDS includes all six operator controls', () => {
  for (const cmd of ['start', 'status', 'resume', 'uat-pass', 'uat-fail', 'raise-cap']) {
    expect(COMMANDS).toContain(cmd);
  }
});

test('flag without value is treated as boolean true', () => {
  const { opts } = parseArgs(['node', 'cli', 'status', '--verbose']);
  expect(opts['verbose']).toBe(true);
});
