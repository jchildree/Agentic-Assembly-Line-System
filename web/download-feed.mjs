const TOP_KEYS = new Set(['version', 'path', 'sha512', 'releaseDate']);
const EXT_FOR_PLATFORM = { win: '.exe', mac: '.dmg' };

function unquote(raw) {
  const v = raw.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) {
    return v.slice(1, -1);
  }
  return v;
}

function setFileField(file, key, raw) {
  const value = unquote(raw);
  if (key === 'size') {
    const n = Number(value);
    file.size = Number.isFinite(n) ? n : null;
  } else {
    file[key] = value;
  }
}

export function parseLatestYml(text) {
  const feed = { version: null, path: null, sha512: null, releaseDate: null, files: [] };
  let inFiles = false;
  let current = null;
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (/^files:\s*$/.test(line)) {
      inFiles = true;
      continue;
    }
    const top = line.match(/^([A-Za-z0-9]+):\s*(.*)$/);
    if (top) {
      inFiles = false;
      if (TOP_KEYS.has(top[1])) feed[top[1]] = unquote(top[2]);
      continue;
    }
    if (!inFiles) continue;
    const item = line.match(/^\s*-\s+([A-Za-z0-9]+):\s*(.*)$/);
    if (item) {
      current = {};
      feed.files.push(current);
      setFileField(current, item[1], item[2]);
      continue;
    }
    const field = line.match(/^\s+([A-Za-z0-9]+):\s*(.*)$/);
    if (field && current) setFileField(current, field[1], field[2]);
  }
  return feed;
}

export function detectPlatform(platformHint, userAgent) {
  const hint = String(platformHint || '');
  const ua = String(userAgent || '');
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return 'other';
  if (/^win/i.test(hint) || /Windows/i.test(ua)) return 'win';
  if (/^mac/i.test(hint) || /Macintosh|Darwin/i.test(ua)) return 'mac';
  return 'other';
}

export function pickInstallers(feed, platform, baseUrl) {
  const ext = EXT_FOR_PLATFORM[platform];
  if (!ext) return null;
  let origin;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return [];
  }
  const out = [];
  for (const file of feed.files) {
    if (typeof file.url !== 'string' || !file.url.toLowerCase().endsWith(ext)) continue;
    let url;
    try {
      url = new URL(file.url, baseUrl);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    const name = file.url.split('/').pop();
    const arch = /arm64/i.test(name) ? 'arm64' : /x64|x86_64/i.test(name) ? 'x64' : null;
    out.push({ name, url: url.href, sha512: file.sha512 || null, size: file.size ?? null, arch });
  }
  return out;
}

export function pickInstaller(feed, platform, baseUrl) {
  const list = pickInstallers(feed, platform, baseUrl);
  return list && list.length ? list[0] : null;
}
