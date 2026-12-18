'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const PROD_ENV = [
  'NODE_ENV', 'PORT', 'DATABASE_URL', 'STORAGE_BACKEND', 'AUTH0_DOMAIN', 'AUTH0_AUDIENCE',
  'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'AAL_TRUST_PROXY', 'AAL_CORS_ORIGINS',
  'APP_BASE_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'GEMINI_API_KEY',
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AAL_MARGIN_MULTIPLIER', 'RELEASES_DIR', 'SENTRY_DSN',
];

describe('Dockerfile', () => {
  const df = read('Dockerfile');
  test('is multi-stage with production-only dependencies', () => {
    expect((df.match(/^FROM /gm) || []).length).toBeGreaterThanOrEqual(2);
    expect(df).toContain('npm ci --omit=dev');
  });
  test('uses an arm64-capable node base and no native build toolchain', () => {
    expect(df).toMatch(/^FROM node:20-(alpine|slim)/m);
    expect(df).not.toMatch(/apk add .*(python|make|g\+\+)/);
  });
  test('includes runtime dirs and excludes the desktop app', () => {
    for (const d of ['adapters', 'config', 'orchestrator', 'schemas', 'scripts', 'hooks', 'web']) {
      expect(df).toMatch(new RegExp('^COPY ' + d + ' '  , 'm'));
    }
    expect(df).not.toMatch(/^COPY app /m);
  });
  test('runs as non-root with a /health healthcheck', () => {
    expect(df).toMatch(/^USER node$/m);
    expect(df).toMatch(/HEALTHCHECK[\s\S]*\/health/);
  });
  test('starts the canonical server', () => {
    expect(df).toContain('CMD ["node", "orchestrator/server.js"]');
    expect(df).toContain('AAL_RUNS_DIR=/data/runs');
  });
});

describe('.dockerignore', () => {
  const di = read('.dockerignore').split(/\r?\n/);
  test.each(['.git', 'node_modules', '.env', 'vault', 'runs', 'app'])('excludes %s', e => {
    expect(di).toContain(e);
  });
  test('does not exclude web', () => {
    expect(di).not.toContain('web');
  });
});

describe('docker-compose.pi.yml', () => {
  const c = yaml.load(read('infra/docker-compose.pi.yml'));
  const api = c.services.api;
  test('binds the origin to loopback only', () => {
    expect(api.ports).toEqual(['127.0.0.1:8080:8080']);
  });
  test('trusts Cloudflare, postgres backend, restart policy', () => {
    expect(api.environment.AAL_TRUST_PROXY).toBe('cloudflare');
    expect(api.environment.STORAGE_BACKEND).toBe('postgres');
    expect(api.restart).toBe('unless-stopped');
  });
  test('persists runs and releases and rotates logs', () => {
    expect(api.volumes).toEqual(expect.arrayContaining([
      expect.stringMatching(/:\/data\/runs$/), expect.stringMatching(/:\/data\/releases$/),
    ]));
    expect(api.logging.options['max-size']).toBeDefined();
  });
});

describe('docker-compose.yml', () => {
  const c = yaml.load(read('docker-compose.yml'));
  test('single api service bound to loopback with required DATABASE_URL', () => {
    expect(Object.keys(c.services)).toEqual(['api']);
    expect(c.services.api.ports).toEqual(['127.0.0.1:8080:8080']);
    expect(c.services.api.environment.DATABASE_URL).toMatch(/\$\{DATABASE_URL:\?/);
    expect(JSON.stringify(c)).not.toContain('change-me');
  });
});

describe('cloudflared config', () => {
  const c = yaml.load(read('infra/pi/cloudflared-config.yml'));
  test('routes api.greensidegaming.org to the loopback origin', () => {
    expect(c.ingress[0]).toEqual({ hostname: 'api.greensidegaming.org', service: 'http://localhost:8080' });
    expect(c.ingress[c.ingress.length - 1].service).toBe('http_status:404');
  });
});

describe('production env docs', () => {
  test('.env.production.example and the runbook list every production variable', () => {
    const ex = read('.env.production.example');
    const rb = read('docs/deploy/pi-cloudflare.md');
    for (const k of PROD_ENV) {
      expect(ex).toMatch(new RegExp('^' + k + '=', 'm'));
      expect(rb).toContain(k);
    }
    expect(ex).toContain('AAL_MARGIN_MULTIPLIER=1.15');
    expect(ex).toContain('APP_BASE_URL=https://api.greensidegaming.org');
  });
  test('runbook covers the required operations', () => {
    const rb = read('docs/deploy/pi-cloudflare.md');
    for (const s of ['ufw', 'db:migrate', 'cloudflared', '127.0.0.1', 'unless-stopped', 'Backups']) {
      expect(rb).toContain(s);
    }
  });
});

describe('ci.yml', () => {
  const ci = yaml.load(read('.github/workflows/ci.yml'));
  test('has test and docker jobs, no deploy job', () => {
    expect(ci.jobs.test).toBeDefined();
    expect(ci.jobs.docker).toBeDefined();
    expect(Object.keys(ci.jobs).join(',')).not.toMatch(/deploy/);
  });
  test('test job runs validators, web check, secret scan and a Postgres service', () => {
    const steps = JSON.stringify(ci.jobs.test.steps);
    for (const s of ['validate:handover', 'validate:acl', 'validate-handovers.js',
      'validate-project-yaml.js', 'secret-scan.js --all', 'check-pins.js', 'build:web']) {
      expect(steps).toContain(s);
    }
    expect(ci.jobs.test.services.postgres.image).toMatch(/^postgres:16/);
  });
  test('docker job builds arm64 without pushing', () => {
    const steps = JSON.stringify(ci.jobs.docker.steps);
    expect(steps).toContain('linux/arm64');
    expect(steps).not.toContain('"push":true');
  });
});
