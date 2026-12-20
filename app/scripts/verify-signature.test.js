'use strict';
const { buildVerifyCommands, findSigntool } = require('./verify-signature');

describe('buildVerifyCommands', () => {
  test('mac app runs codesign deep strict, spctl execute, and stapler', () => {
    const cmds = buildVerifyCommands({ platform: 'darwin', target: '/x/App.app' });
    expect(cmds.map((c) => c.cmd)).toEqual(['codesign', 'spctl', 'xcrun']);
    expect(cmds[0].args).toEqual(['--verify', '--deep', '--strict', '--verbose=2', '/x/App.app']);
    expect(cmds[1].args).toContain('execute');
    expect(cmds[2].args).toEqual(['stapler', 'validate', '/x/App.app']);
  });
  test('mac dmg uses spctl open context', () => {
    const cmds = buildVerifyCommands({ platform: 'darwin', target: '/x/App.dmg' });
    expect(cmds[1].args).toEqual(['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', '/x/App.dmg']);
  });
  test('windows runs signtool verify with the given path', () => {
    const cmds = buildVerifyCommands({ platform: 'win32', target: 'C:\\x\\Setup.exe', signtoolPath: 'C:\\sdk\\signtool.exe' });
    expect(cmds).toEqual([{ cmd: 'C:\\sdk\\signtool.exe', args: ['verify', '/pa', '/v', 'C:\\x\\Setup.exe'] }]);
  });
  test('unsupported platform throws', () => {
    expect(() => buildVerifyCommands({ platform: 'linux', target: 'x' })).toThrow(/unsupported platform/);
  });
});

describe('findSigntool', () => {
  test('honours SIGNTOOL_PATH', () => {
    expect(findSigntool({ SIGNTOOL_PATH: 'D:\\st.exe' })).toBe('D:\\st.exe');
  });
  test('falls back to signtool on PATH when no SDK is present', () => {
    expect(findSigntool({})).toMatch(/signtool(\.exe)?$/);
  });
});
