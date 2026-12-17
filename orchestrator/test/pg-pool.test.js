'use strict';

const { createPool, POOL_DEFAULTS } = require('../storage/pg-pool');

const NEON_URL = 'postgres://app:secret@ep-example-123.us-east-2.aws.neon.tech/aals?sslmode=require';

describe('createPool', () => {
  const pools = [];
  const make = env => {
    const p = createPool(env);
    pools.push(p);
    return p;
  };
  afterAll(async () => {
    await Promise.all(pools.map(p => p.end()));
  });

  test('throws when DATABASE_URL is missing', () => {
    expect(() => createPool({})).toThrow('DATABASE_URL is required');
  });

  test('requires TLS with certificate verification by default', () => {
    const pool = make({ DATABASE_URL: NEON_URL });
    expect(pool.options.ssl).toEqual({ rejectUnauthorized: true });
  });

  test('strips sslmode from the URL so the explicit ssl option is authoritative', () => {
    const pool = make({ DATABASE_URL: NEON_URL });
    expect(pool.options.connectionString).not.toMatch(/sslmode/);
    expect(pool.options.connectionString).toMatch(/ep-example-123\.us-east-2\.aws\.neon\.tech/);
  });

  test('PG_SSL=disable turns TLS off for local test databases', () => {
    const pool = make({
      DATABASE_URL: 'postgres://postgres:test@localhost:55432/aals_test',
      PG_SSL: 'disable',
    });
    expect(pool.options.ssl).toBe(false);
  });

  test('applies serverless-friendly limits', () => {
    const pool = make({ DATABASE_URL: NEON_URL });
    expect(POOL_DEFAULTS.max).toBe(5);
    expect(pool.options.max).toBe(5);
    expect(pool.options.idleTimeoutMillis).toBe(30000);
    expect(pool.options.connectionTimeoutMillis).toBe(10000);
    expect(pool.options.statement_timeout).toBe(15000);
  });

  test('PG_POOL_MAX overrides the default max', () => {
    const pool = make({ DATABASE_URL: NEON_URL, PG_POOL_MAX: '10' });
    expect(pool.options.max).toBe(10);
  });
});
