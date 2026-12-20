'use strict';
const { validateVersion, parseArgs, planBump } = require('./bump-version');

const pkgText = `${JSON.stringify({ name: 'ourobores', version: '0.1.0', main: 'main.js' }, null, 2)}\n`;
const lockText = `${JSON.stringify({
  name: 'ourobores',
  version: '0.1.0',
  lockfileVersion: 3,
  packages: {
    '': { name: 'ourobores', version: '0.1.0' },
    'node_modules/x': { version: '1.0.0' },
  },
}, null, 2)}\n`;

describe('validateVersion', () => {
  test.each(['0.1.1', '1.0.0', '0.1.1-rc.1'])('accepts %s', (v) => {
    expect(validateVersion(v)).toBe(v);
  });

  test.each(['1.2', 'v1.2.3', '01.2.3', '1.2.3-', '1.2.3+build'])('rejects %s', (v) => {
    expect(() => validateVersion(v)).toThrow(/invalid version/);
  });
});

describe('parseArgs', () => {
  test('reads the version and flags', () => {
    expect(parseArgs(['0.2.0', '--dry-run', '--no-tag'])).toEqual({
      version: '0.2.0',
      dryRun: true,
      allowDirty: false,
      allowMain: false,
      noTag: true,
    });
  });

  test('requires a version', () => {
    expect(() => parseArgs(['--dry-run'])).toThrow(/usage/);
  });

  test('rejects unknown flags', () => {
    expect(() => parseArgs(['0.2.0', '--force'])).toThrow(/unknown flag --force/);
  });
});

describe('planBump', () => {
  test('rewrites package.json and both lock root versions, nothing else', () => {
    const out = planBump({ pkgText, lockText, version: '0.2.0' });
    expect(out.oldVersion).toBe('0.1.0');
    const pkg = JSON.parse(out.pkgText);
    expect(pkg.version).toBe('0.2.0');
    expect(pkg.main).toBe('main.js');
    const lock = JSON.parse(out.lockText);
    expect(lock.version).toBe('0.2.0');
    expect(lock.packages[''].version).toBe('0.2.0');
    expect(lock.packages['node_modules/x'].version).toBe('1.0.0');
  });

  test('throws on an invalid version', () => {
    expect(() => planBump({ pkgText, lockText, version: 'v9' })).toThrow(/invalid version/);
  });
});
