#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const schema = require('../schemas/project.schema.json');
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function findProjectYamls(root) {
  const results = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (entry.name === 'project.yaml') results.push(full);
    }
  }
  walk(root);
  return results;
}

function validateFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  let data;
  try {
    data = yaml.load(raw);
  } catch (e) {
    return { path: filePath, errors: `YAML parse error: ${e.message}` };
  }
  if (!data || typeof data !== 'object') {
    return { path: filePath, errors: 'File must be a YAML object' };
  }
  const ok = validate(data);
  if (!ok) return { path: filePath, errors: ajv.errorsText(validate.errors) };
  return null;
}

function main() {
  const root = process.argv[2] || 'vault';
  const files = findProjectYamls(root);

  if (files.length === 0) {
    console.log(`No project.yaml files found under ${root} -- nothing to validate.`);
    process.exit(0);
  }

  const failures = files.map(validateFile).filter(Boolean);

  if (failures.length === 0) {
    console.log(`OK: ${files.length} project.yaml file(s) validated.`);
    process.exit(0);
  }

  for (const f of failures) {
    console.error(`FAIL: ${f.path}`);
    console.error(`      ${f.errors}`);
  }
  process.exit(1);
}

main();
