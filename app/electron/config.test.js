'use strict';

const { pickConfig, resolveAppConfig, ConfigError, DEFAULT_API_BASE_URL } = require('./config');

const full = {
  AUTH0_DOMAIN: 'idp.example.test',
  AUTH0_CLIENT_ID: 'desktop-cid',
  AUTH0_AUDIENCE: 'https://api.example.test/',
};

function enoent() {
  const err = new Error('no such file');
  err.code = 'ENOENT';
  throw err;
}

test('env values are used and the API base URL defaults to the hosted API', () => {
  expect(pickConfig(full, {})).toEqual({
    auth0Domain: 'idp.example.test',
    auth0ClientId: 'desktop-cid',
    auth0Audience: 'https://api.example.test/',
    apiBaseUrl: DEFAULT_API_BASE_URL,
  });
  expect(DEFAULT_API_BASE_URL).toBe('https://api.greensidegaming.org');
});

test('build file supplies values when env is empty', () => {
  const build = {
    auth0Domain: 'build.test',
    auth0ClientId: 'build-cid',
    auth0Audience: 'https://build.test/',
    apiBaseUrl: 'http://localhost:3000/api/',
  };
  const cfg = pickConfig({}, build);
  expect(cfg.auth0Domain).toBe('build.test');
  expect(cfg.apiBaseUrl).toBe('http://localhost:3000/api');
});

test('env overrides the build file', () => {
  const cfg = pickConfig({ ...full }, { auth0Domain: 'build.test', auth0ClientId: 'b', auth0Audience: 'b' });
  expect(cfg.auth0Domain).toBe('idp.example.test');
});

test('no Auth0 values anywhere throws ConfigError naming each missing key', () => {
  expect(() => pickConfig({}, {})).toThrow(ConfigError);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_DOMAIN/);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_CLIENT_ID/);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_AUDIENCE/);
});

test('plain http for a remote API host is rejected', () => {
  expect(() => pickConfig({ ...full, AAL_API_BASE_URL: 'http://example.com/api' }, {})).toThrow(/https/);
});

test('loopback http is allowed for development', () => {
  expect(pickConfig({ ...full, AAL_API_BASE_URL: 'http://127.0.0.1:3000/api/' }, {}).apiBaseUrl)
    .toBe('http://127.0.0.1:3000/api');
});

test('an unparsable API base URL is a ConfigError', () => {
  expect(() => pickConfig({ ...full, AAL_API_BASE_URL: 'not a url' }, {})).toThrow(ConfigError);
});

test('resolveAppConfig reads the build file when present', () => {
  const readFile = () => JSON.stringify({ auth0Domain: 'f.test', auth0ClientId: 'fc', auth0Audience: 'fa' });
  expect(resolveAppConfig({ env: {}, configPath: 'x', readFile }).auth0Domain).toBe('f.test');
});

test('resolveAppConfig treats a missing build file as empty and fails on missing Auth0 values', () => {
  expect(() => resolveAppConfig({ env: {}, configPath: 'x', readFile: enoent })).toThrow(ConfigError);
});

test('resolveAppConfig surfaces invalid JSON in the build file as ConfigError', () => {
  expect(() => resolveAppConfig({ env: {}, configPath: 'x', readFile: () => '{not json' })).toThrow(ConfigError);
});
