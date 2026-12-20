'use strict';

const { createTenantContext, TenantScopeError } = require('../tenant-scope');

describe('createTenantContext - fail closed', () => {
  test('throws when tenant id is missing', () => {
    expect(() => createTenantContext()).toThrow(TenantScopeError);
  });

  test('throws when tenant id is an empty string', () => {
    expect(() => createTenantContext('')).toThrow(TenantScopeError);
  });

  test('throws when tenant id contains spaces (not filesystem-safe)', () => {
    expect(() => createTenantContext('acme corp')).toThrow(TenantScopeError);
  });

  test('throws when tenant id contains a path separator', () => {
    expect(() => createTenantContext('a/b')).toThrow(TenantScopeError);
  });

  test('throws when tenant id is the parent-directory token', () => {
    expect(() => createTenantContext('..')).toThrow(TenantScopeError);
  });
});

describe('tenant context - namespaced paths', () => {
  test('scopedPath prefixes the vault-relative path with the tenant id', () => {
    const ctx = createTenantContext('tenant-123');
    expect(ctx.scopedPath('handover/spec.md')).toBe('tenant-123/handover/spec.md');
  });

  test('scopedPath normalizes backslashes to forward slashes', () => {
    const ctx = createTenantContext('tenant-123');
    expect(ctx.scopedPath('handover\\spec.md')).toBe('tenant-123/handover/spec.md');
  });

  test('scopedPath rejects parent-directory traversal (cross-tenant escape)', () => {
    const ctx = createTenantContext('tenant-123');
    expect(() => ctx.scopedPath('../tenant-456/secret.md')).toThrow(TenantScopeError);
  });

  test('scopedPath rejects an absolute path', () => {
    const ctx = createTenantContext('tenant-123');
    expect(() => ctx.scopedPath('/etc/passwd')).toThrow(TenantScopeError);
  });

  test('scopedPath rejects an embedded traversal segment', () => {
    const ctx = createTenantContext('tenant-123');
    expect(() => ctx.scopedPath('handover/../../tenant-456/x.md')).toThrow(TenantScopeError);
  });

  test('tenantId is exposed for attribution', () => {
    const ctx = createTenantContext('tenant-123');
    expect(ctx.tenantId).toBe('tenant-123');
  });
});

const { isTenantContext } = require('../tenant-scope');

describe('isTenantContext', () => {
  test('accepts a context from createTenantContext', () => {
    expect(isTenantContext(createTenantContext('acme'))).toBe(true);
  });

  test('rejects a bare tenant string', () => {
    expect(isTenantContext('acme')).toBe(false);
  });

  test('rejects a forged object with the same shape', () => {
    expect(isTenantContext({ tenantId: 'acme', scopedPath: () => '' })).toBe(false);
  });

  test('rejects null and undefined', () => {
    expect(isTenantContext(null)).toBe(false);
    expect(isTenantContext(undefined)).toBe(false);
  });
});
