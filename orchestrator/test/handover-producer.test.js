const fs = require('fs');
const os = require('os');
const path = require('path');
const { sha256File, pinSourceFiles, validateEnvelope, writeHandover, buildOutPath, readAndValidateHandover, readHandoverBody, buildEnvelope } = require('../handover-producer');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hp-test-'));
}

function makeFile(dir, name, content) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, content, 'utf8');
  return p;
}

function validEnvelope(overrides = {}) {
  return {
    schema_version: '1.0',
    run_id: 'run-001',
    handover_id: 'PHASE-03-INPUT-TO-BUILD-2026-06-01T00-00-00Z',
    phase_id: '03',
    from_agent: 'input-ai',
    from_provider: 'gemini',
    to_agent: 'build-ai',
    to_provider: 'claude-code',
    issued_at: '2026-06-01T00:00:00Z',
    status: 'READY',
    replaces: null,
    languages_declared: ['javascript'],
    source_files: [],
    acceptance_criteria: [{ id: 'AC-03-01', description: 'All requirements gathered.' }],
    open_questions: [],
    blockers: [],
    confidence: 'high',
    producer_run_log: 'runs/run-001/input-ai.log',
    producer_cost_estimate_usd: 0.05,
    ...overrides
  };
}

describe('product_type on the envelope', () => {
  test('schema accepts each valid product_type', () => {
    for (const pt of ['software', 'image', 'gif', 'architecture', 'research_paper']) {
      expect(() => validateEnvelope(validEnvelope({ product_type: pt }))).not.toThrow();
    }
  });

  test('schema rejects an unknown product_type', () => {
    expect(() => validateEnvelope(validEnvelope({ product_type: 'spreadsheet' }))).toThrow();
  });

  test('buildEnvelope sets product_type when provided', () => {
    const env = buildEnvelope({
      runId: 'run-001', phaseId: '03', fromAgent: 'input-ai', toAgent: 'build-ai',
      productType: 'research_paper'
    });
    expect(env.product_type).toBe('research_paper');
    expect(() => validateEnvelope(env)).not.toThrow();
  });

  test('buildEnvelope omits product_type when not provided (back-compat)', () => {
    const env = buildEnvelope({
      runId: 'run-001', phaseId: '03', fromAgent: 'input-ai', toAgent: 'build-ai'
    });
    expect('product_type' in env).toBe(false);
    expect(() => validateEnvelope(env)).not.toThrow();
  });
});

test('sha256File returns 64-char hex string', () => {
  const dir = tmpDir();
  const p = makeFile(dir, 'req.md', 'hello world');
  const hash = sha256File(p);
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  expect(hash).not.toBe('');
});

test('sha256File is deterministic -- same content yields same hash', () => {
  const dir = tmpDir();
  const p1 = makeFile(dir, 'a.md', 'same content');
  const p2 = makeFile(dir, 'b.md', 'same content');
  expect(sha256File(p1)).toBe(sha256File(p2));
});

test('pinSourceFiles returns path+sha for each file', () => {
  const dir = tmpDir();
  makeFile(dir, 'req.md', 'reqs');
  const result = pinSourceFiles(['req.md'], dir);
  expect(result).toHaveLength(1);
  expect(result[0].path).toBe('req.md');
  expect(result[0].sha256).toMatch(/^[a-f0-9]{64}$/);
});

test('validateEnvelope passes for valid envelope', () => {
  expect(() => validateEnvelope(validEnvelope())).not.toThrow();
});

test('validateEnvelope throws for missing schema_version', () => {
  const env = validEnvelope();
  delete env.schema_version;
  expect(() => validateEnvelope(env)).toThrow();
});

test('validateEnvelope throws for invalid status', () => {
  expect(() => validateEnvelope(validEnvelope({ status: 'NOPE' }))).toThrow();
});

test('validateEnvelope throws for invalid confidence', () => {
  expect(() => validateEnvelope(validEnvelope({ confidence: 'sure' }))).toThrow();
});

test('writeHandover creates file with YAML frontmatter', () => {
  const dir = tmpDir();
  const outPath = path.join(dir, 'handover', 'h.md');
  writeHandover({ envelope: validEnvelope(), body: '## Summary\nDone.', outPath });
  const content = fs.readFileSync(outPath, 'utf8');
  expect(content).toContain('schema_version:');
  expect(content).toContain('from_agent: input-ai');
  expect(content).toContain('## Summary');
});

test('writeHandover throws for invalid envelope', () => {
  const dir = tmpDir();
  const outPath = path.join(dir, 'h.md');
  const bad = validEnvelope({ status: 'INVALID' });
  expect(() => writeHandover({ envelope: bad, body: '', outPath })).toThrow();
});

test('buildOutPath returns correct filename shape', () => {
  const p = buildOutPath('vault', 'my-proj', 'input-ai', 'build-ai', 'run-001');
  expect(p).toContain(path.join('vault', 'my-proj', 'handover'));
  expect(path.basename(p)).toMatch(/^PHASE-03-INPUT-TO-BUILD-.+\.md$/);
});

test('readAndValidateHandover returns parsed envelope for a valid file', () => {
  const dir = tmpDir();
  const outPath = path.join(dir, 'handover', 'h.md');
  writeHandover({ envelope: validEnvelope(), body: '## Summary', outPath });
  const data = readAndValidateHandover(outPath);
  expect(data.from_agent).toBe('input-ai');
  expect(data.schema_version).toBe('1.0');
});

test('readAndValidateHandover throws for malformed handover file', () => {
  const dir = tmpDir();
  const bad = path.join(dir, 'bad.md');
  fs.writeFileSync(bad, '---\nfrom_agent: input-ai\n---\nbody', 'utf8');
  expect(() => readAndValidateHandover(bad)).toThrow();
});

test('readHandoverBody returns the markdown body without the envelope', () => {
  const dir = tmpDir();
  const outPath = path.join(dir, 'handover', 'h.md');
  writeHandover({ envelope: validEnvelope(), body: 'a cartoon hamburger with a smiling face', outPath });
  expect(readHandoverBody(outPath)).toBe('a cartoon hamburger with a smiling face');
});

describe('writeHandover outside the vault', () => {
  test('a path on another drive is not ACL-checked (path.relative returns an absolute path there)', () => {
    const dir = tmpDir();
    const realRelative = path.relative;
    const spy = jest.spyOn(path, 'relative').mockImplementation((from, to) => (String(to).includes('elsewhere') ? String(to).replace(/\\/g, '/') : realRelative(from, to)));
    const saved = { v: process.env.AAL_VAULT_ROOT, a: process.env.AAL_AGENT_ID };
    process.env.AAL_VAULT_ROOT = path.join(dir, 'vault');
    process.env.AAL_AGENT_ID = 'no-such-agent';
    try {
      const out = path.join(dir, 'elsewhere', 'h.md');
      expect(() => writeHandover({ envelope: validEnvelope(), body: 'x', outPath: out })).not.toThrow();
      expect(fs.existsSync(out)).toBe(true);
    } finally {
      spy.mockRestore();
      for (const [k, v] of [['AAL_VAULT_ROOT', saved.v], ['AAL_AGENT_ID', saved.a]]) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
