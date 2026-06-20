const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');

const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '../handover.schema.json'), 'utf8'));
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

function envelope(fixture) {
  return matter(fs.readFileSync(path.join(__dirname, '../fixtures', fixture), 'utf8')).data;
}

test('valid envelope passes', () => {
  expect(validate(envelope('handover-valid.md'))).toBe(true);
});

test('malformed envelope is rejected', () => {
  expect(validate(envelope('handover-invalid.md'))).toBe(false);
});

const goldenDir = path.join(__dirname, '../../runs/_golden/hello-world');
const goldenEnvelopes = fs.readdirSync(goldenDir).filter(f => /^PHASE-.*\.md$/.test(f));

test('golden run contains the full Input->Build->QA envelope chain', () => {
  expect(goldenEnvelopes.length).toBeGreaterThanOrEqual(3);
});

test.each(goldenEnvelopes)('golden envelope %s validates against the schema', (file) => {
  const data = matter(fs.readFileSync(path.join(goldenDir, file), 'utf8')).data;
  const ok = validate(data);
  if (!ok) throw new Error(`${file} failed schema: ${JSON.stringify(validate.errors)}`);
  expect(ok).toBe(true);
});

test('golden cost-report.json matches the CostTracker.report shape (ADR-012)', () => {
  const report = JSON.parse(fs.readFileSync(path.join(goldenDir, 'cost-report.json'), 'utf8'));
  expect(typeof report.total_usd).toBe('number');
  expect(typeof report.cap_usd).toBe('number');
  expect(typeof report.lanes).toBe('object');
  expect(typeof report.cacheSavingsUsd).toBe('number');
});
