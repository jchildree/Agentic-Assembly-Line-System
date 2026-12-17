'use strict';

const { serializeConfig } = require('./write-config');
const { ConfigError } = require('../electron/config');

const env = {
  AUTH0_DOMAIN: 'idp.example.test',
  AUTH0_CLIENT_ID: 'desktop-cid',
  AUTH0_AUDIENCE: 'https://api.example.test/',
  AAL_API_BASE_URL: 'https://greensidegaming.org/api/',
};

test('serializeConfig emits the camelCase build contract with a normalized API base URL', () => {
  const parsed = JSON.parse(serializeConfig(env));
  expect(parsed).toEqual({
    auth0Domain: 'idp.example.test',
    auth0ClientId: 'desktop-cid',
    auth0Audience: 'https://api.example.test/',
    apiBaseUrl: 'https://greensidegaming.org/api',
  });
});

test('serializeConfig ends with a newline and contains only ASCII', () => {
  const text = serializeConfig(env);
  expect(text.endsWith('\n')).toBe(true);
  expect(/^[\x00-\x7F]*$/.test(text)).toBe(true);
});

test('serializeConfig fails when required Auth0 values are absent', () => {
  expect(() => serializeConfig({})).toThrow(ConfigError);
});
