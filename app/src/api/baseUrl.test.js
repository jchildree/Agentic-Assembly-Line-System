import { assertApiBaseUrl } from './baseUrl';

test('accepts https and strips trailing slashes', () => {
  expect(assertApiBaseUrl('https://api.greensidegaming.org/')).toBe('https://api.greensidegaming.org');
});

test('accepts loopback http for development', () => {
  expect(assertApiBaseUrl('http://localhost:3000/api')).toBe('http://localhost:3000/api');
  expect(assertApiBaseUrl('http://127.0.0.1:3000/api')).toBe('http://127.0.0.1:3000/api');
});

test('rejects plain http for a remote host', () => {
  expect(() => assertApiBaseUrl('http://greensidegaming.org/api')).toThrow(/https/);
});

test('rejects empty, missing, and non-URL values', () => {
  expect(() => assertApiBaseUrl('')).toThrow(/required/);
  expect(() => assertApiBaseUrl(undefined)).toThrow(/required/);
  expect(() => assertApiBaseUrl('not a url')).toThrow(/valid URL/);
});
