import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLatestYml, pickInstaller, pickInstallers, detectPlatform } from '../download-feed.mjs';

const BASE = 'https://api.greensidegaming.org/releases/';

const WIN_YML = [
  'version: 0.1.0',
  'files:',
  '  - url: Agentic-Assembly-Line-Setup-0.1.0.exe',
  '    sha512: WINHASH==',
  '    size: 90112000',
  'path: Agentic-Assembly-Line-Setup-0.1.0.exe',
  'sha512: WINHASH==',
  "releaseDate: '2026-12-17T10:00:00.000Z'",
  '',
].join('\n');

const MAC_YML = [
  'version: 0.1.0',
  'files:',
  '  - url: Agentic-Assembly-Line-0.1.0-mac.zip',
  '    sha512: ZIPHASH==',
  '    size: 100000000',
  '  - url: Agentic-Assembly-Line-0.1.0.dmg',
  '    sha512: DMGHASH==',
  '    size: 110000000',
  'path: Agentic-Assembly-Line-0.1.0-mac.zip',
  'sha512: ZIPHASH==',
  "releaseDate: '2026-12-17T10:00:00.000Z'",
  '',
].join('\n');

test('parseLatestYml reads top-level keys and the files list', () => {
  const feed = parseLatestYml(WIN_YML);
  assert.equal(feed.version, '0.1.0');
  assert.equal(feed.path, 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(feed.releaseDate, '2026-12-17T10:00:00.000Z');
  assert.equal(feed.files.length, 1);
  assert.equal(feed.files[0].sha512, 'WINHASH==');
  assert.equal(feed.files[0].size, 90112000);
});

test('parseLatestYml returns every file entry for macOS', () => {
  const feed = parseLatestYml(MAC_YML);
  assert.equal(feed.files.length, 2);
  assert.equal(feed.files[1].url, 'Agentic-Assembly-Line-0.1.0.dmg');
});

test('parseLatestYml tolerates CRLF line endings and comments', () => {
  const feed = parseLatestYml('# generated\r\n' + WIN_YML.replace(/\n/g, '\r\n'));
  assert.equal(feed.version, '0.1.0');
  assert.equal(feed.files.length, 1);
});

test('pickInstaller selects the .exe for win', () => {
  const inst = pickInstaller(parseLatestYml(WIN_YML), 'win', BASE);
  assert.equal(inst.name, 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(inst.url, BASE + 'Agentic-Assembly-Line-Setup-0.1.0.exe');
  assert.equal(inst.sha512, 'WINHASH==');
  assert.equal(inst.size, 90112000);
});

test('pickInstaller selects the .dmg, not the .zip, for mac', () => {
  const inst = pickInstaller(parseLatestYml(MAC_YML), 'mac', BASE);
  assert.equal(inst.name, 'Agentic-Assembly-Line-0.1.0.dmg');
  assert.equal(inst.sha512, 'DMGHASH==');
});

test('pickInstaller percent-encodes names with spaces', () => {
  const yml = WIN_YML.replace('Agentic-Assembly-Line-Setup-0.1.0.exe', 'Agentic Line 0.1.0.exe');
  const inst = pickInstaller(parseLatestYml(yml), 'win', BASE);
  assert.equal(inst.url, BASE + 'Agentic%20Line%200.1.0.exe');
});

test('pickInstaller refuses a cross-origin download URL', () => {
  const yml = WIN_YML.replace('Agentic-Assembly-Line-Setup-0.1.0.exe', 'https://evil.example/x.exe');
  assert.equal(pickInstaller(parseLatestYml(yml), 'win', BASE), null);
});

test('pickInstaller returns null for unknown platforms and missing extensions', () => {
  assert.equal(pickInstaller(parseLatestYml(WIN_YML), 'other', BASE), null);
  assert.equal(pickInstaller(parseLatestYml(WIN_YML), 'mac', BASE), null);
});

test('detectPlatform classifies desktop browsers', () => {
  assert.equal(detectPlatform('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'win');
  assert.equal(detectPlatform('MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.equal(detectPlatform('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)'), 'other');
});

test('detectPlatform does not treat Darwin as Windows and iOS as macOS', () => {
  assert.equal(detectPlatform('Darwin', 'Darwin'), 'mac');
  assert.equal(detectPlatform('iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'other');
});

test('pickInstallers returns every dmg with arch for mac', () => {
  const yml = MAC_YML.replace('Agentic-Assembly-Line-0.1.0.dmg', 'Agentic-Assembly-Line-0.1.0-x64.dmg')
    + '';
  const list = pickInstallers(parseLatestYml(yml.replace('  - url: Agentic-Assembly-Line-0.1.0-mac.zip', '  - url: Agentic-Assembly-Line-0.1.0-arm64.dmg\n    sha512: ARMHASH==\n    size: 1\n  - url: Agentic-Assembly-Line-0.1.0-mac.zip')), 'mac', BASE);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((i) => i.arch).sort(), ['arm64', 'x64']);
});
