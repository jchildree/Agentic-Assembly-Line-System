'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SDK_BIN = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';

function buildVerifyCommands({ platform, target, signtoolPath }) {
  if (platform === 'darwin') {
    if (target.endsWith('.dmg')) {
      return [
        { cmd: 'codesign', args: ['--verify', '--verbose=2', target] },
        { cmd: 'spctl', args: ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=4', target] },
        { cmd: 'xcrun', args: ['stapler', 'validate', target] },
      ];
    }
    return [
      { cmd: 'codesign', args: ['--verify', '--deep', '--strict', '--verbose=2', target] },
      { cmd: 'spctl', args: ['--assess', '--type', 'execute', '--verbose=4', target] },
      { cmd: 'xcrun', args: ['stapler', 'validate', target] },
    ];
  }
  if (platform === 'win32') {
    return [{ cmd: signtoolPath || 'signtool', args: ['verify', '/pa', '/v', target] }];
  }
  throw new Error(`unsupported platform: ${platform}`);
}

function findSigntool(env) {
  if (env.SIGNTOOL_PATH) return env.SIGNTOOL_PATH;
  const base = env.PROGRAMFILES_X86 ? path.join(env.PROGRAMFILES_X86, 'Windows Kits', '10', 'bin') : SDK_BIN;
  if (fs.existsSync(base)) {
    const versions = fs.readdirSync(base).filter((d) => /^10\./.test(d)).sort().reverse();
    for (const v of versions) {
      const p = path.join(base, v, 'x64', 'signtool.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'signtool';
}

function verify({ platform, target, allowUnsigned, env }) {
  if (allowUnsigned) {
    console.warn(`[verify-signature] --allow-unsigned: skipping verification of ${target}`);
    return 0;
  }
  if (!fs.existsSync(target)) {
    console.error(`[verify-signature] target not found: ${target}`);
    return 1;
  }
  const signtoolPath = platform === 'win32' ? findSigntool(env) : undefined;
  for (const { cmd, args } of buildVerifyCommands({ platform, target, signtoolPath })) {
    console.log(`> ${cmd} ${args.join(' ')}`);
    const res = spawnSync(cmd, args, { stdio: 'inherit' });
    if (res.error) {
      console.error(`[verify-signature] ${cmd} failed to start: ${res.error.message}`);
      return 1;
    }
    if (res.status !== 0) return res.status || 1;
  }
  console.log(`[verify-signature] OK: ${target}`);
  return 0;
}

module.exports = { buildVerifyCommands, findSigntool, verify };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const get = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const target = get('--target');
  if (!target) {
    console.error('usage: verify-signature.js --target <path> [--platform darwin|win32] [--allow-unsigned]');
    process.exit(2);
  }
  const platform = get('--platform') || process.platform;
  process.exit(verify({ platform, target, allowUnsigned: argv.includes('--allow-unsigned'), env: process.env }));
}
