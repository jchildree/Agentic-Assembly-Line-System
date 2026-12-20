'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico');

const ICO_SIZES = [16, 32, 48, 256];
const ICNS_CHUNKS = [['ic08', 256], ['ic09', 512], ['ic10', 1024]];

async function renderPng(source, size) {
  return sharp(source)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

function buildIcns(chunks) {
  const parts = [];
  for (const [type, data] of chunks) {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(data.length + 8, 4);
    parts.push(header, data);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 4, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

async function generateIcons({ source, outDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const icoPngs = [];
  for (const size of ICO_SIZES) icoPngs.push(await renderPng(source, size));
  const ico = await pngToIco(icoPngs);
  const icoPath = path.join(outDir, 'icon.ico');
  fs.writeFileSync(icoPath, ico);

  const icnsChunks = [];
  for (const [type, size] of ICNS_CHUNKS) icnsChunks.push([type, await renderPng(source, size)]);
  const icnsPath = path.join(outDir, 'icon.icns');
  fs.writeFileSync(icnsPath, buildIcns(icnsChunks));
  return { ico: icoPath, icns: icnsPath };
}

module.exports = { generateIcons, buildIcns, ICO_SIZES, ICNS_CHUNKS };

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  generateIcons({
    source: path.join(root, 'assets', 'ourobores-icon.png'),
    outDir: path.join(root, 'build'),
  })
    .then((r) => console.log('wrote', r.ico, r.icns))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
