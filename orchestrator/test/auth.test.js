'use strict';

const { createTokenAuthenticator } = require('../auth');
const { TenantScopeError } = require('../tenant-scope');

describe('createTokenAuthenticator', () => {
  describe('factory validation', () => {
    test('throws when verifyFn is null', () => {
      expect(() => createTokenAuthenticator(null)).toThrow();
    });

    test('throws when verifyFn is not a function', () => {
      expect(() => createTokenAuthenticator('x')).toThrow();
    });

    test('returns an object with an authenticate method', () => {
      const auth = createTokenAuthenticator(jest.fn());
      expect(typeof auth.authenticate).toBe('function');
    });
  });

  describe('authenticate', () => {
    test('happy path: returns tenantContext, tier, and claims', () => {
      const claims = { tenant_id: 'tenant-123', sub_tier: 'pro' };
      const verifyFn = jest.fn().mockReturnValue(claims);
      const auth = createTokenAuthenticator(verifyFn);

      const result = auth.authenticate('a.signed.jwt');

      expect(verifyFn).toHaveBeenCalledWith('a.signed.jwt');
      expect(result.tenantContext.tenantId).toBe('tenant-123');
      expect(result.tier).toBe('pro');
      expect(result.claims).toBe(claims);
    });

    test('tier is optional: claims without sub_tier yields tier null', () => {
      const verifyFn = jest.fn().mockReturnValue({ tenant_id: 'tenant-123' });
      const auth = createTokenAuthenticator(verifyFn);

      const result = auth.authenticate('a.signed.jwt');

      expect(result.tier).toBeNull();
      expect(result.tenantContext.tenantId).toBe('tenant-123');
    });

    test('tier null when sub_tier is empty string', () => {
      const verifyFn = jest.fn().mockReturnValue({ tenant_id: 'tenant-123', sub_tier: '' });
      const auth = createTokenAuthenticator(verifyFn);

      expect(auth.authenticate('a.signed.jwt').tier).toBeNull();
    });

    test('verify failure propagates (fail closed, not swallowed)', () => {
      const verifyError = new Error('invalid signature');
      const verifyFn = jest.fn().mockImplementation(() => {
        throw verifyError;
      });
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('bad.jwt')).toThrow(verifyError);
    });

    test('missing tenant claim throws TenantScopeError', () => {
      const verifyFn = jest.fn().mockReturnValue({ sub_tier: 'pro' });
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('a.signed.jwt')).toThrow(TenantScopeError);
    });

    test('empty-string tenant_id throws TenantScopeError', () => {
      const verifyFn = jest.fn().mockReturnValue({ tenant_id: '' });
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('a.signed.jwt')).toThrow(TenantScopeError);
    });

    test('non-string tenant_id throws TenantScopeError', () => {
      const verifyFn = jest.fn().mockReturnValue({ tenant_id: 123 });
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('a.signed.jwt')).toThrow(TenantScopeError);
    });

    test('forged unsafe tenant_id is rejected by createTenantContext', () => {
      const verifyFn = jest.fn().mockReturnValue({ tenant_id: '../evil' });
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('a.signed.jwt')).toThrow(TenantScopeError);
    });

    test('empty token throws and verifyFn is not called', () => {
      const verifyFn = jest.fn();
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate('')).toThrow('token is required');
      expect(verifyFn).not.toHaveBeenCalled();
    });

    test('undefined token throws and verifyFn is not called', () => {
      const verifyFn = jest.fn();
      const auth = createTokenAuthenticator(verifyFn);

      expect(() => auth.authenticate(undefined)).toThrow('token is required');
      expect(verifyFn).not.toHaveBeenCalled();
    });
  });
});
