'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateIcons, buildIcns, ICO_SIZES, ICNS_CHUNKS } = require('./generate-icons');

const SOURCE = path.join(__dirname, '..', 'assets', 'ourobores-icon.png');

describe('buildIcns', () => {
  test('wraps chunks with big-endian length headers', () => {
    const payload = Buffer.from([1, 2, 3, 4]);
    const out = buildIcns([['ic08', payload]]);
    expect(out.toString('ascii', 0, 4)).toBe('icns');
    expect(out.readUInt32BE(4)).toBe(out.length);
    expect(out.toString('ascii', 8, 12)).toBe('ic08');
    expect(out.readUInt32BE(12)).toBe(payload.length + 8);
    expect(out.subarray(16)).toEqual(payload);
  });
});

describe('generateIcons', () => {
  test('writes a multi-size ICO and an ICNS with valid headers', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
    const result = await generateIcons({ source: SOURCE, outDir });
    const ico = fs.readFileSync(result.ico);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(ICO_SIZES.length);
    const icns = fs.readFileSync(result.icns);
    expect(icns.toString('ascii', 0, 4)).toBe('icns');
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    expect(ICNS_CHUNKS.map(([t]) => t)).toEqual(['ic08', 'ic09', 'ic10']);
  }, 120000);
});
