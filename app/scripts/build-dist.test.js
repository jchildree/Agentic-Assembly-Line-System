'use strict';
const { resolveSigning, applySigningMode } = require('./build-dist');

const MAC_SIGN_ENV = {
  CSC_LINK: 'BASE64',
  CSC_KEY_PASSWORD: 'pw',
  APPLE_API_KEY: '/tmp/k.p8',
  APPLE_API_KEY_ID: 'KEYID',
  APPLE_API_ISSUER: 'ISS',
  APPLE_TEAM_ID: 'TEAM',
};
const WIN_SIGN_ENV = {
  AZURE_TENANT_ID: 't',
  AZURE_CLIENT_ID: 'c',
  AZURE_CLIENT_SECRET: 's',
  AZURE_TS_ENDPOINT: 'https://eus.codesigning.azure.net',
  AZURE_TS_ACCOUNT: 'acct',
  AZURE_TS_PROFILE: 'prof',
  AZURE_PUBLISHER_NAME: 'Pub',
};
const BASE = {
  win: { target: [], icon: 'build/icon.ico', signtoolOptions: { signingHashAlgorithms: ['sha256'] } },
  mac: { target: [], hardenedRuntime: true, gatekeeperAssess: false, entitlements: 'e.plist', entitlementsInherit: 'i.plist', notarize: true },
};

describe('resolveSigning', () => {
  test('mac signed with API key notary set', () => {
    expect(resolveSigning(MAC_SIGN_ENV, 'mac', {}).signed).toBe(true);
  });
  test('mac signed with Apple ID notary set', () => {
    const env = { CSC_LINK: 'x', CSC_KEY_PASSWORD: 'y', APPLE_ID: 'a', APPLE_APP_SPECIFIC_PASSWORD: 'p', APPLE_TEAM_ID: 'T' };
    expect(resolveSigning(env, 'mac', {}).signed).toBe(true);
  });
  test('mac unsigned when notary creds missing', () => {
    const env = { CSC_LINK: 'x', CSC_KEY_PASSWORD: 'y' };
    const r = resolveSigning(env, 'mac', {});
    expect(r.signed).toBe(false);
    expect(r.missing).toContain('notary credentials');
  });
  test('win signed with Azure variables', () => {
    expect(resolveSigning(WIN_SIGN_ENV, 'win', {}).signed).toBe(true);
  });
  test('forced unsigned flag wins over complete env', () => {
    expect(resolveSigning(WIN_SIGN_ENV, 'win', { unsigned: true }).signed).toBe(false);
  });
  test('REQUIRE_SIGNING=1 throws when signing is incomplete', () => {
    expect(() => resolveSigning({ REQUIRE_SIGNING: '1' }, 'win', {})).toThrow(/AZURE_TENANT_ID/);
  });
});

describe('applySigningMode', () => {
  test('unsigned strips signing and notarization on mac', () => {
    const out = applySigningMode(BASE, { platform: 'mac', signed: false });
    expect(out.mac.identity).toBeNull();
    expect(out.mac.notarize).toBe(false);
    expect(out.mac.hardenedRuntime).toBe(false);
    expect(out.mac.entitlements).toBeUndefined();
  });
  test('signed mac keeps hardened runtime and notarize', () => {
    const out = applySigningMode(BASE, { platform: 'mac', signed: true });
    expect(out.mac.hardenedRuntime).toBe(true);
    expect(out.mac.notarize).toBe(true);
    expect(out.mac.entitlements).toBe('e.plist');
  });
  test('signed win injects azureSignOptions and keeps signtoolOptions', () => {
    const out = applySigningMode(BASE, { platform: 'win', signed: true, azure: { endpoint: 'e', codeSigningAccountName: 'a', certificateProfileName: 'p', publisherName: 'P' } });
    expect(out.win.azureSignOptions.certificateProfileName).toBe('p');
    expect(out.win.signtoolOptions.signingHashAlgorithms).toEqual(['sha256']);
  });
  test('unsigned win removes signing options and disables signing', () => {
    const out = applySigningMode(BASE, { platform: 'win', signed: false });
    expect(out.win.signtoolOptions).toBeUndefined();
    expect(out.win.azureSignOptions).toBeUndefined();
    expect(out.win.signExecutable).toBe(false);
  });
  test('does not mutate the input config', () => {
    const copy = JSON.stringify(BASE);
    applySigningMode(BASE, { platform: 'mac', signed: false });
    applySigningMode(BASE, { platform: 'win', signed: true, azure: { endpoint: 'e', codeSigningAccountName: 'a', certificateProfileName: 'p', publisherName: 'P' } });
    expect(JSON.stringify(BASE)).toBe(copy);
  });
});
