'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const { sha512Base64, validateFeed, planUpload, applyUpload, parseArgs, main } = require('../../scripts/upload-release');

const VERSION = '1.4.2';
const EXE = 'AAL-1.4.2-setup.exe';
const EXE_BYTES = Buffer.from('fake installer bytes');

function feedFor(dir, { feedName = 'latest.yml', version = VERSION, files } = {}) {
  const entries = files || [
    { url: EXE, sha512: sha512Base64(EXE_BYTES), size: EXE_BYTES.length },
  ];
  const doc = {
    version,
    files: entries,
    path: entries[0].url,
    sha512: entries[0].sha512,
    releaseDate: '2026-12-17T00:00:00.000Z',
  };
  const text = yaml.dump(doc);
  fs.writeFileSync(path.join(dir, feedName), text);
  return text;
}

describe('validateFeed', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upl-'));
    fs.writeFileSync(path.join(dir, EXE), EXE_BYTES);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('accepts a feed whose installer matches sha512 and size', () => {
    const text = feedFor(dir);
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.files).toEqual([EXE]);
  });

  test('rejects a sha512 mismatch', () => {
    const text = feedFor(dir, { files: [{ url: EXE, sha512: 'AAAA', size: EXE_BYTES.length }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/sha512 mismatch for AAL-1.4.2-setup.exe/);
  });

  test('rejects a size mismatch', () => {
    const text = feedFor(dir, { files: [{ url: EXE, sha512: sha512Base64(EXE_BYTES), size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/size mismatch/);
  });

  test('rejects an installer referenced by the feed but absent on disk', () => {
    const text = feedFor(dir, { files: [{ url: 'AAL-1.4.2-mac.zip', sha512: 'x', size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/AAL-1.4.2-mac.zip missing from artifacts dir/);
  });

  test('rejects a url that is not a bare filename (traversal and subdirs)', () => {
    for (const bad of ['../evil.exe', 'sub/evil.exe', 'sub\\evil.exe', '..']) {
      const text = feedFor(dir, { files: [{ url: bad, sha512: 'x', size: 1 }] });
      const r = validateFeed('latest.yml', text, dir);
      expect(r.ok).toBe(false);
      expect(r.errors.join('\n')).toMatch(/bare filename/);
    }
  });

  test('rejects a non-installer extension', () => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const text = feedFor(dir, { files: [{ url: 'notes.txt', sha512: sha512Base64(Buffer.from('x')), size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/is not an installer/);
  });

  test('rejects an installer whose name lacks the feed version (immutable caching)', () => {
    fs.writeFileSync(path.join(dir, 'AAL-setup.exe'), EXE_BYTES);
    const text = feedFor(dir, { files: [{ url: 'AAL-setup.exe', sha512: sha512Base64(EXE_BYTES), size: EXE_BYTES.length }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/not versioned with 1.4.2/);
  });

  test('rejects a feed with no version or no files', () => {
    const r = validateFeed('latest.yml', 'files: []\n', dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/missing version/);
    expect(r.errors.join('\n')).toMatch(/no files listed/);
  });

  test('rejects invalid YAML without throwing', () => {
    const r = validateFeed('latest.yml', 'version: [unclosed', dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/invalid YAML/);
  });

  test('includes a blockmap beside the installer when present', () => {
    fs.writeFileSync(path.join(dir, `${EXE}.blockmap`), 'bm');
    const text = feedFor(dir);
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(true);
    expect(r.files).toEqual([EXE, `${EXE}.blockmap`]);
  });
});

describe('planUpload / applyUpload / CLI', () => {
  let art;
  let rel;
  beforeEach(() => {
    art = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'));
    rel = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
    fs.writeFileSync(path.join(art, EXE), EXE_BYTES);
    fs.writeFileSync(path.join(art, `${EXE}.blockmap`), 'bm');
    feedFor(art);
  });
  afterEach(() => {
    fs.rmSync(art, { recursive: true, force: true });
    fs.rmSync(rel, { recursive: true, force: true });
  });

  test('plan lists binaries first and the feed yml last', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(true);
    expect(plan.ops.map((o) => o.name)).toEqual([EXE, `${EXE}.blockmap`, 'latest.yml']);
  });

  test('missing primary feed is an error', () => {
    fs.rmSync(path.join(art, 'latest.yml'));
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/latest.yml not found/);
  });

  test('unknown channel is an error', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'nightly' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/unknown channel/);
  });

  test('an existing versioned binary with different bytes is a conflict', () => {
    fs.writeFileSync(path.join(rel, EXE), 'DIFFERENT');
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/different content/);
  });

  test('a corrupt artifact blocks the whole plan (no partial publish)', () => {
    fs.writeFileSync(path.join(art, EXE), 'tampered');
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.ops).toEqual([]);
  });

  test('apply copies every file and is idempotent on re-run', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    applyUpload(plan.ops, rel);
    expect(fs.readFileSync(path.join(rel, EXE)).equals(EXE_BYTES)).toBe(true);
    expect(fs.existsSync(path.join(rel, 'latest.yml'))).toBe(true);
    expect(fs.readdirSync(rel).filter((n) => n.includes('.tmp-'))).toEqual([]);
    const again = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(again.ok).toBe(true);
    applyUpload(again.ops, rel);
    expect(fs.readdirSync(rel).sort()).toEqual([EXE, `${EXE}.blockmap`, 'latest.yml'].sort());
  });

  test('parseArgs reads flags and defaults to dry run', () => {
    const a = parseArgs(['--artifacts', 'x', '--channel', 'beta']);
    expect(a).toEqual({ apply: false, artifacts: 'x', channel: 'beta' });
    expect(parseArgs(['--apply']).apply).toBe(true);
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown argument/);
  });

  test('main without required flags exits 2', () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(main([])).toBe(2);
    errSpy.mockRestore();
  });

  test('main dry run exits 0 and copies nothing', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const code = main(['--artifacts', art, '--channel', 'latest', '--releases', rel]);
    logSpy.mockRestore();
    expect(code).toBe(0);
    expect(fs.readdirSync(rel)).toEqual([]);
  });

  test('main with --apply publishes and exits 0; a tampered artifact exits 1', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(main(['--artifacts', art, '--channel', 'latest', '--releases', rel, '--apply'])).toBe(0);
    fs.writeFileSync(path.join(art, EXE), 'tampered');
    expect(main(['--artifacts', art, '--channel', 'latest', '--releases', rel, '--apply'])).toBe(1);
    logSpy.mockRestore();
    errSpy.mockRestore();
  });
});
