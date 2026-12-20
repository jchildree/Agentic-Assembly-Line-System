'use strict';
const fs = require('fs');
const path = require('path');

const MAC_NOTARY_A = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER'];
const MAC_NOTARY_B = ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'];
const WIN_AZURE = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_TS_ENDPOINT', 'AZURE_TS_ACCOUNT', 'AZURE_TS_PROFILE', 'AZURE_PUBLISHER_NAME'];

function hasAll(env, names) {
  return names.every((n) => Boolean(env[n]));
}

function resolveSigning(env, platform, opts = {}) {
  if (opts.unsigned) return { signed: false, missing: ['--unsigned flag'] };
  let missing = [];
  if (platform === 'mac') {
    if (!env.CSC_LINK) missing.push('CSC_LINK');
    if (!env.CSC_KEY_PASSWORD) missing.push('CSC_KEY_PASSWORD');
    if (!hasAll(env, MAC_NOTARY_A) && !hasAll(env, MAC_NOTARY_B)) missing.push('notary credentials');
  } else if (platform === 'win') {
    missing = WIN_AZURE.filter((n) => !env[n]);
  } else {
    throw new Error(`unknown platform: ${platform}`);
  }
  const signed = missing.length === 0;
  if (!signed && env.REQUIRE_SIGNING === '1') {
    throw new Error(`signing required for ${platform} but missing: ${missing.join(', ')}`);
  }
  return { signed, missing };
}

function applySigningMode(config, signing) {
  const cfg = JSON.parse(JSON.stringify(config));
  if (signing.platform === 'mac') {
    if (!signing.signed) {
      cfg.mac.identity = null;
      cfg.mac.notarize = false;
      cfg.mac.hardenedRuntime = false;
      delete cfg.mac.entitlements;
      delete cfg.mac.entitlementsInherit;
    }
  } else if (signing.platform === 'win') {
    if (signing.signed) {
      cfg.win.azureSignOptions = signing.azure;
    } else {
      delete cfg.win.signtoolOptions;
      delete cfg.win.azureSignOptions;
      cfg.win.signExecutable = false;
    }
  }
  return cfg;
}

function azureOptionsFromEnv(env) {
  return {
    publisherName: env.AZURE_PUBLISHER_NAME,
    endpoint: env.AZURE_TS_ENDPOINT,
    codeSigningAccountName: env.AZURE_TS_ACCOUNT,
    certificateProfileName: env.AZURE_TS_PROFILE,
  };
}

function parseArgs(argv) {
  const out = { platform: null, unsigned: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--platform') out.platform = argv[++i];
    else if (argv[i] === '--unsigned') out.unsigned = true;
  }
  if (out.platform !== 'win' && out.platform !== 'mac') {
    throw new Error('usage: build-dist.js --platform win|mac [--unsigned]');
  }
  return out;
}

async function runBuild({ platform, unsigned, env, root }) {
  const { build, Platform } = require('electron-builder');
  const base = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8'));
  const resolved = resolveSigning(env, platform, { unsigned });
  if (!resolved.signed) {
    console.warn(`[build-dist] ${platform} build is UNSIGNED. Missing: ${resolved.missing.join(', ')}`);
  }
  if (platform === 'mac' && !resolved.signed) env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  const config = applySigningMode(base, {
    platform,
    signed: resolved.signed,
    azure: platform === 'win' ? azureOptionsFromEnv(env) : undefined,
  });
  delete config.publish;
  const targets = platform === 'win' ? Platform.WINDOWS.createTarget() : Platform.MAC.createTarget();
  await build({ projectDir: root, targets, config, publish: 'never' });
}

module.exports = { resolveSigning, applySigningMode, azureOptionsFromEnv, parseArgs };

if (require.main === module) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  runBuild({ platform: args.platform, unsigned: args.unsigned, env: process.env, root: path.resolve(__dirname, '..') })
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
}
