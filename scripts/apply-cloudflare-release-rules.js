#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const RULES_PATH = path.resolve(__dirname, '..', 'config', 'cloudflare', 'releases-cache-rules.json');

function loadRules(file = RULES_PATH) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!doc || !Array.isArray(doc.rules) || doc.rules.length === 0) {
    throw new Error(`no rules in ${file}`);
  }
  return doc;
}

async function main(argv) {
  const apply = argv.includes('--apply');
  const doc = loadRules();
  if (!apply) {
    console.log(JSON.stringify(doc, null, 2));
    console.log('dry run: nothing sent. Re-run with --apply and env CF_ZONE_ID and CF_API_TOKEN.');
    return 0;
  }
  const zone = process.env.CF_ZONE_ID;
  const token = process.env.CF_API_TOKEN;
  if (!zone || !token) {
    console.error('CF_ZONE_ID and CF_API_TOKEN are required for --apply');
    return 2;
  }
  const url = `https://api.cloudflare.com/client/v4/zones/${zone}/rulesets/phases/http_request_cache_settings/entrypoint`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(doc),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success !== true) {
    console.error(JSON.stringify(body.errors || body));
    return 1;
  }
  console.log('cache rules applied to zone entrypoint');
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err.message); process.exitCode = 1; }
  );
}

module.exports = { loadRules, RULES_PATH };
