import { parseLatestYml, pickInstallers, detectPlatform } from './download-feed.mjs';

const FEED_FILES = { win: 'latest.yml', mac: 'latest-mac.yml' };
const LABELS = { win: 'Windows', mac: 'macOS' };
const MB = 1024 * 1024;

function feedBaseUrl() {
  const meta = document.querySelector('meta[name="update-feed-base"]');
  const base = new URL(meta ? meta.content : '/releases/', location.href);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base.href;
}

async function fetchFeed(base, file) {
  const res = await fetch(new URL(file, base), { cache: 'no-store' });
  if (!res.ok) throw new Error(`${file} returned ${res.status}`);
  return parseLatestYml(await res.text());
}

function renderInstaller(root, platform, installer, version) {
  const section = document.createElement('section');
  section.className = 'installer';

  const heading = document.createElement('h2');
  heading.textContent = `${LABELS[platform]}${installer.arch ? ' (' + installer.arch + ')' : ''} ${version}`;

  const link = document.createElement('a');
  link.className = 'button';
  link.href = installer.url;
  link.textContent = `Download for ${LABELS[platform]}`;

  const file = document.createElement('p');
  const sizeText = installer.size ? ` (${(installer.size / MB).toFixed(1)} MB)` : '';
  file.textContent = `File: ${installer.name}${sizeText}`;

  const sum = document.createElement('p');
  sum.textContent = 'SHA-512: ';
  const code = document.createElement('code');
  code.textContent = installer.sha512 || 'not published';
  sum.appendChild(code);

  section.append(heading, link, file, sum);
  root.appendChild(section);
}

async function main() {
  const base = feedBaseUrl();
  const platform = detectPlatform(navigator.userAgentData?.platform || navigator.platform, navigator.userAgent);
  const root = document.getElementById('installers');
  const status = document.getElementById('status');
  const unsupported = document.getElementById('unsupported');

  const settled = await Promise.allSettled(['win', 'mac'].map((p) => fetchFeed(base, FEED_FILES[p])));
  const order = platform === 'other' ? ['win', 'mac'] : [platform, platform === 'win' ? 'mac' : 'win'];
  let rendered = 0;
  for (const p of order) {
    const result = settled[p === 'win' ? 0 : 1];
    if (result.status !== 'fulfilled') continue;
    for (const installer of pickInstallers(result.value, p, base) || []) {
      renderInstaller(root, p, installer, result.value.version);
      rendered++;
    }
  }

  status.textContent = rendered ? '' : 'Downloads are temporarily unavailable. Please try again later.';
  if (platform === 'other') unsupported.hidden = false;
}

main();
