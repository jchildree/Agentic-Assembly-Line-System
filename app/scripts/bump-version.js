'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const USAGE = 'usage: npm --prefix app run release:bump -- <X.Y.Z[-pre]> [--dry-run] [--allow-dirty] [--allow-main] [--no-tag]';

function validateVersion(version) {
  if (!SEMVER.test(version)) {
    throw new Error(`invalid version "${version}" (expected X.Y.Z or X.Y.Z-prerelease)`);
  }
  return version;
}

function parseArgs(argv) {
  const out = { version: null, dryRun: false, allowDirty: false, allowMain: false, noTag: false };
  for (const arg of argv) {
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--allow-dirty') out.allowDirty = true;
    else if (arg === '--allow-main') out.allowMain = true;
    else if (arg === '--no-tag') out.noTag = true;
    else if (arg.startsWith('--')) throw new Error(`unknown flag ${arg}`);
    else if (out.version === null) out.version = arg;
    else throw new Error(`unexpected argument ${arg}`);
  }
  if (out.version === null) throw new Error(USAGE);
  validateVersion(out.version);
  return out;
}

function planBump({ pkgText, lockText, version }) {
  validateVersion(version);
  const pkg = JSON.parse(pkgText);
  const lock = JSON.parse(lockText);
  const oldVersion = pkg.version;
  pkg.version = version;
  lock.version = version;
  if (lock.packages && lock.packages['']) lock.packages[''].version = version;
  return {
    oldVersion,
    pkgText: `${JSON.stringify(pkg, null, 2)}\n`,
    lockText: `${JSON.stringify(lock, null, 2)}\n`,
  };
}

function git(args) {
  return execFileSync('git', args, { cwd: APP_DIR, encoding: 'utf8' }).trim();
}

function tagExists(tag) {
  try {
    git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`]);
    return true;
  } catch {
    return false;
  }
}

function run(argv) {
  const opts = parseArgs(argv);
  const tag = `v${opts.version}`;
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!opts.allowMain && (branch === 'main' || branch === 'master')) {
    throw new Error(`refusing to bump on ${branch}; create a feature branch or pass --allow-main`);
  }
  if (!opts.allowDirty && git(['status', '--porcelain']) !== '') {
    throw new Error('working tree is dirty; commit or stash first, or pass --allow-dirty');
  }
  if (!opts.noTag && tagExists(tag)) throw new Error(`tag ${tag} already exists`);

  const pkgPath = path.join(APP_DIR, 'package.json');
  const lockPath = path.join(APP_DIR, 'package-lock.json');
  const plan = planBump({
    pkgText: fs.readFileSync(pkgPath, 'utf8'),
    lockText: fs.readFileSync(lockPath, 'utf8'),
    version: opts.version,
  });
  if (plan.oldVersion === opts.version) throw new Error(`app is already at version ${opts.version}`);

  console.log(`${plan.oldVersion} -> ${opts.version} on branch ${branch}`);
  if (opts.dryRun) {
    console.log('dry run: no files changed, no commit, no tag');
    return;
  }

  fs.writeFileSync(pkgPath, plan.pkgText);
  fs.writeFileSync(lockPath, plan.lockText);
  git(['add', 'package.json', 'package-lock.json']);
  git(['commit', '-m', `chore(release): ${tag}`, '--', 'package.json', 'package-lock.json']);
  if (!opts.noTag) {
    git(['tag', '-a', tag, '-m', `Agentic Assembly Line ${tag}`]);
    console.log(`committed and tagged ${tag}`);
    console.log(`next: git push origin ${branch} ${tag}`);
  } else {
    console.log('committed (no tag)');
    console.log(`next: git push origin ${branch}`);
  }
}

module.exports = { validateVersion, parseArgs, planBump, run };

if (require.main === module) {
  try {
    run(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
