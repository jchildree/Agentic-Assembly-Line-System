#!/usr/bin/env node
// Usage: node route.js <Speed|Nitpick|Builder> <App|Arch|Writing> <Caveman|Normal|Structured>
const path = require('path');
const fs = require('fs');

const [q1, q2, q3] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'route.json'), 'utf8'));
const skills = data[`${q1}|${q2}|${q3}`];

if (!skills) {
  console.error(`No route for ${q1}|${q2}|${q3}`);
  process.exit(1);
}

console.log(skills.join('\n'));
