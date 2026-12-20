#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yaml = require('js-yaml');

const CHANNEL_FEEDS = {
  latest: ['latest.yml', 'latest-mac.yml'],
  beta: ['beta.yml', 'beta-mac.yml'],
};
const PRIMARY_FEED = { latest: 'latest.yml', beta: 'beta.yml' };
const INSTALLER_EXTS = new Set(['.exe', '.dmg', '.zip']);

function sha512Base64(buf) {
  return crypto.createHash('sha512').update(buf).digest('base64');
}

function isBareFilename(name) {
  return typeof name === 'string'
    && name.length > 0
    && name !== '.'
    && name !== '..'
    && !name.includes('\\')
    && path.posix.basename(name) === name;
}

function feedEntries(doc) {
  if (Array.isArray(doc.files) && doc.files.length > 0) return doc.files;
  if (doc.path) return [{ url: doc.path, sha512: doc.sha512, size: doc.size }];
  return [];
}

function validateFeed(feedName, feedText, artifactsDir) {
  const errors = [];
  const files = [];
  let doc;
  try {
    doc = yaml.load(feedText);
  } catch (err) {
    return { ok: false, errors: [`${feedName}: invalid YAML: ${err.message}`], files };
  }
  if (!doc || typeof doc !== 'object') {
    return { ok: false, errors: [`${feedName}: not a mapping`], files };
  }
  if (typeof doc.version !== 'string' || doc.version.length === 0) {
    errors.push(`${feedName}: missing version`);
  }
  const entries = feedEntries(doc);
  if (entries.length === 0) {
    errors.push(`${feedName}: no files listed`);
  }
  for (const entry of entries) {
    const url = entry && entry.url;
    if (!isBareFilename(url)) {
      errors.push(`${feedName}: url must be a bare filename, got ${JSON.stringify(url)}`);
      continue;
    }
    if (!INSTALLER_EXTS.has(path.extname(url).toLowerCase())) {
      errors.push(`${feedName}: ${url} is not an installer (.exe .dmg .zip)`);
      continue;
    }
    if (doc.version && !url.includes(doc.version)) {
      errors.push(`${feedName}: ${url} is not versioned with ${doc.version} (immutable caching requires version in name)`);
    }
    let buf;
    try {
      buf = fs.readFileSync(path.join(artifactsDir, url));
    } catch (_) {
      errors.push(`${feedName}: ${url} missing from artifacts dir`);
      continue;
    }
    if (sha512Base64(buf) !== entry.sha512) {
      errors.push(`${feedName}: sha512 mismatch for ${url}`);
    }
    if (entry.size !== undefined && Number(entry.size) !== buf.length) {
      errors.push(`${feedName}: size mismatch for ${url}`);
    }
    files.push(url);
    const blockmap = `${url}.blockmap`;
    if (fs.existsSync(path.join(artifactsDir, blockmap))) files.push(blockmap);
  }
  return { ok: errors.length === 0, errors, files };
}

function planUpload({ artifactsDir, releasesDir, channel }) {
  const feeds = CHANNEL_FEEDS[channel];
  if (!feeds) {
    return { ok: false, errors: [`unknown channel ${channel}`], ops: [] };
  }
  const errors = [];
  const binaryOps = [];
  const feedOps = [];
  const seen = new Set();
  const present = feeds.filter((f) => fs.existsSync(path.join(artifactsDir, f)));
  if (!present.includes(PRIMARY_FEED[channel])) {
    errors.push(`${PRIMARY_FEED[channel]} not found in ${artifactsDir}`);
  }
  for (const feed of present) {
    const text = fs.readFileSync(path.join(artifactsDir, feed), 'utf8');
    const v = validateFeed(feed, text, artifactsDir);
    errors.push(...v.errors);
    if (!v.ok) continue;
    for (const name of v.files) {
      if (seen.has(name)) continue;
      seen.add(name);
      const from = path.join(artifactsDir, name);
      const to = path.join(releasesDir, name);
      if (fs.existsSync(to) && sha512Base64(fs.readFileSync(to)) !== sha512Base64(fs.readFileSync(from))) {
        errors.push(`${name} already exists in releases dir with different content (versioned binaries are immutable)`);
        continue;
      }
      binaryOps.push({ name, from, to });
    }
    feedOps.push({ name: feed, from: path.join(artifactsDir, feed), to: path.join(releasesDir, feed) });
  }
  if (errors.length > 0) {
    return { ok: false, errors, ops: [] };
  }
  return { ok: true, errors: [], ops: [...binaryOps, ...feedOps] };
}

function applyUpload(ops, releasesDir) {
  fs.mkdirSync(releasesDir, { recursive: true });
  for (const op of ops) {
    if (fs.existsSync(op.to) && sha512Base64(fs.readFileSync(op.to)) === sha512Base64(fs.readFileSync(op.from))) {
      continue;
    }
    const tmp = `${op.to}.tmp-${process.pid}`;
    fs.copyFileSync(op.from, tmp);
    fs.renameSync(tmp, op.to);
  }
}

function parseArgs(argv) {
  const out = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--artifacts') out.artifacts = argv[++i];
    else if (a === '--channel') out.channel = argv[++i];
    else if (a === '--releases') out.releases = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args.artifacts || !args.channel) {
    console.error('usage: upload-release.js --artifacts <dir> --channel latest|beta [--releases <dir>] [--apply]');
    return 2;
  }
  const artifactsDir = path.resolve(args.artifacts);
  const releasesDir = path.resolve(args.releases || process.env.RELEASES_DIR || path.join(__dirname, '..', 'app', 'dist'));
  const plan = planUpload({ artifactsDir, releasesDir, channel: args.channel });
  if (!plan.ok) {
    for (const e of plan.errors) console.error(`ERROR ${e}`);
    return 1;
  }
  for (const op of plan.ops) {
    console.log(`${args.apply ? 'copy' : 'would copy'} ${op.name} -> ${op.to}`);
  }
  if (!args.apply) {
    console.log('dry run: nothing copied. Re-run with --apply to publish.');
    return 0;
  }
  applyUpload(plan.ops, releasesDir);
  console.log(`published ${plan.ops.length} files to ${releasesDir}`);
  return 0;
}

module.exports = { CHANNEL_FEEDS, PRIMARY_FEED, sha512Base64, validateFeed, planUpload, applyUpload, parseArgs, main };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
