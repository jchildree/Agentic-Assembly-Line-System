'use strict';

const fs = require('fs');
const os = require('os');
const pathMod = require('path');
const http = require('http');
const { cacheControlFor, contentTypeFor, resolveReleasePath, createReleaseServer } = require('../release-static');

describe('cacheControlFor', () => {
  test('yml feeds revalidate every time', () => {
    for (const f of ['latest.yml', 'latest-mac.yml', 'beta.yml', 'beta-mac.yml']) {
      expect(cacheControlFor(f)).toBe('no-cache, must-revalidate');
    }
  });

  test('versioned binaries and blockmaps are immutable for one year', () => {
    for (const f of ['AAL-1.4.2-setup.exe', 'AAL-1.4.2.dmg', 'AAL-1.4.2-mac.zip', 'AAL-1.4.2-setup.exe.blockmap']) {
      expect(cacheControlFor(f)).toBe('public, max-age=31536000, immutable');
    }
  });

  test('extension match is case-insensitive', () => {
    expect(cacheControlFor('LATEST.YML')).toBe('no-cache, must-revalidate');
  });
});

describe('contentTypeFor', () => {
  test('maps each allowed extension', () => {
    expect(contentTypeFor('latest.yml')).toBe('text/yaml; charset=utf-8');
    expect(contentTypeFor('x.exe')).toBe('application/octet-stream');
    expect(contentTypeFor('x.dmg')).toBe('application/x-apple-diskimage');
    expect(contentTypeFor('x.zip')).toBe('application/zip');
    expect(contentTypeFor('x.exe.blockmap')).toBe('application/octet-stream');
  });

  test('returns null for anything not allowed', () => {
    expect(contentTypeFor('secret.txt')).toBeNull();
    expect(contentTypeFor('server.js')).toBeNull();
  });
});

describe('resolveReleasePath', () => {
  const root = pathMod.resolve('/srv/releases');

  test('resolves a flat allowed file under the releases root', () => {
    const r = resolveReleasePath(root, '/releases/latest.yml');
    expect(r.ok).toBe(true);
    expect(r.name).toBe('latest.yml');
    expect(r.filePath).toBe(pathMod.join(root, 'latest.yml'));
  });

  test.each([
    ['/releases/..%2Fsecret.yml', 404],
    ['/releases/%2e%2e%2fsecret.yml', 404],
    ['/releases/..%5Csecret.yml', 404],
    ['/releases/sub%2Flatest.yml', 404],
    ['/releases/latest.yml%00.txt', 404],
    ['/releases/a%00b.yml', 404],
    ['/releases/..', 404],
    ['/releases/.', 404],
    ['/releases/', 404],
    ['/releases/secret.txt', 404],
    ['/other/latest.yml', 404],
    ['/releases/%E0%A4%A', 400],
  ])('rejects %s with %i', (p, status) => {
    const r = resolveReleasePath(root, p);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(status);
  });
});

function fakeRes() {
  const res = { statusCode: null, headers: null, body: '', ended: false };
  res.writeHead = (status, headers) => { res.statusCode = status; res.headers = headers; };
  res.end = (chunk) => { if (chunk) res.body += chunk; res.ended = true; };
  res.destroy = () => { res.destroyed = true; };
  return res;
}

describe('createReleaseServer.serve (unit)', () => {
  let dir;
  let handler;
  beforeEach(() => {
    dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), 'rel-'));
    fs.writeFileSync(pathMod.join(dir, 'latest.yml'), 'version: 1.4.2\n');
    fs.writeFileSync(pathMod.join(dir, 'AAL-1.4.2-setup.exe'), 'EXE');
    handler = createReleaseServer({ releasesDir: dir });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  async function pipeServe(method, p) {
    const chunks = [];
    const res = fakeRes();
    res.write = (c) => { chunks.push(c); return true; };
    res.on = () => res;
    res.once = () => res;
    res.emit = () => true;
    const done = new Promise((resolve) => {
      const origEnd = res.end;
      res.end = (c) => { origEnd(c); resolve(); };
    });
    await handler.serve(method, p, res);
    if (method === 'GET' && res.statusCode === 200) await done;
    return res;
  }

  test('GET yml returns 200 with no-cache headers and Content-Length', async () => {
    const res = await pipeServe('GET', '/releases/latest.yml');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-cache, must-revalidate');
    expect(res.headers['Content-Type']).toBe('text/yaml; charset=utf-8');
    expect(res.headers['Content-Length']).toBe(Buffer.byteLength('version: 1.4.2\n'));
  });

  test('GET installer returns immutable cache headers', async () => {
    const res = await pipeServe('GET', '/releases/AAL-1.4.2-setup.exe');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
  });

  test('HEAD returns headers and no body', async () => {
    const res = fakeRes();
    await handler.serve('HEAD', '/releases/AAL-1.4.2-setup.exe', res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Length']).toBe(3);
    expect(res.body).toBe('');
    expect(res.ended).toBe(true);
  });

  test('POST and PUT get 405 with Allow header', async () => {
    for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = fakeRes();
      await handler.serve(m, '/releases/latest.yml', res);
      expect(res.statusCode).toBe(405);
      expect(res.headers.Allow).toBe('GET, HEAD');
    }
  });

  test('missing file is 404 with no cache-control leak', async () => {
    const res = fakeRes();
    await handler.serve('GET', '/releases/beta.yml', res);
    expect(res.statusCode).toBe(404);
    expect(res.headers['Cache-Control']).toBeUndefined();
  });

  test('a directory named like an allowed file is 404', async () => {
    fs.mkdirSync(pathMod.join(dir, 'dir.yml'));
    const res = fakeRes();
    await handler.serve('GET', '/releases/dir.yml', res);
    expect(res.statusCode).toBe(404);
  });

  test('traversal attempt never reads outside the releases dir', async () => {
    fs.writeFileSync(pathMod.join(pathMod.dirname(dir), 'leak.yml'), 'SECRET');
    const res = fakeRes();
    await handler.serve('GET', '/releases/..%2Fleak.yml', res);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('SECRET');
    fs.rmSync(pathMod.join(pathMod.dirname(dir), 'leak.yml'));
  });
});

describe('server.js routes /releases/ before the API', () => {
  const { createServer } = require('../server');
  let dir;
  let server;
  let base;
  let apiCalls;

  beforeAll(async () => {
    dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), 'relsrv-'));
    fs.writeFileSync(pathMod.join(dir, 'latest.yml'), 'version: 9.9.9\n');
    fs.writeFileSync(pathMod.join(dir, 'AAL-9.9.9-setup.exe'), 'BIN');
    apiCalls = 0;
    const deps = {
      apiRouter: async () => { apiCalls += 1; return { status: 200, body: { api: true } }; },
      webhookHandler: async () => ({ status: 503, body: {} }),
      releases: createReleaseServer({ releasesDir: dir }),
    };
    server = createServer(deps);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function request(method, p) {
    return new Promise((resolve, reject) => {
      const req = http.request(base + p, { method }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  test('GET latest.yml is served from disk, not the API', async () => {
    const before = apiCalls;
    const r = await request('GET', '/releases/latest.yml');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-cache, must-revalidate');
    expect(r.body).toBe('version: 9.9.9\n');
    expect(apiCalls).toBe(before);
  });

  test('GET installer has immutable cache headers', async () => {
    const r = await request('GET', '/releases/AAL-9.9.9-setup.exe');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  test('HEAD installer returns no body', async () => {
    const r = await request('HEAD', '/releases/AAL-9.9.9-setup.exe');
    expect(r.status).toBe(200);
    expect(r.body).toBe('');
  });

  test('encoded traversal does not escape to the filesystem or the API', async () => {
    const r = await request('GET', '/releases/..%2F..%2Fpackage.json');
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('"name"');
  });

  test('POST to a release is 405', async () => {
    const r = await request('POST', '/releases/latest.yml');
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('GET, HEAD');
  });

  test('non-release paths still reach the API', async () => {
    const r = await request('GET', '/api/anything');
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ api: true });
  });
});

describe('checked-in Cloudflare cache rules match the origin policy', () => {
  const { loadRules, RULES_PATH } = require('../../scripts/apply-cloudflare-release-rules');

  test('rules file exists and parses', () => {
    expect(fs.existsSync(RULES_PATH)).toBe(true);
    const doc = loadRules();
    expect(Array.isArray(doc.rules)).toBe(true);
    expect(doc.rules.length).toBe(2);
  });

  test('yml rule bypasses the edge cache on the api host', () => {
    const yml = loadRules().rules.find((r) => /\.yml/.test(r.expression));
    expect(yml).toBeDefined();
    expect(yml.action).toBe('set_cache_settings');
    expect(yml.action_parameters.cache).toBe(false);
    expect(yml.expression).toContain('/releases/');
    expect(yml.expression).toContain('http.host eq "api.greensidegaming.org"');
  });

  test('binary rule caches one year at edge and in browser', () => {
    const bin = loadRules().rules.find((r) => /\.exe/.test(r.expression));
    expect(bin).toBeDefined();
    expect(bin.action_parameters.cache).toBe(true);
    expect(bin.action_parameters.edge_ttl).toEqual({ mode: 'override_origin', default: 31536000 });
    expect(bin.action_parameters.browser_ttl).toEqual({ mode: 'override_origin', default: 31536000 });
    for (const ext of ['.exe', '.dmg', '.zip', '.blockmap']) {
      expect(bin.expression).toContain(`ends_with(http.request.uri.path, "${ext}")`);
    }
  });

  test('edge TTL equals the origin max-age in the header policy', () => {
    const bin = loadRules().rules.find((r) => /\.exe/.test(r.expression));
    expect(bin.action_parameters.edge_ttl.default).toBe(31536000);
    expect(cacheControlFor('x.exe')).toContain('max-age=31536000');
  });
});
