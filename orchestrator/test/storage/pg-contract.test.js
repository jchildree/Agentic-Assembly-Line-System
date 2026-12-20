'use strict';

const path = require('path');
const { selectTestBackend, openTestPool } = require('./pg-test-env');
const { makePgAdapter, PG_CAPS } = require('./adapters');
const { runContractSuite } = require('./contract');
const { runConcurrencySuite } = require('./concurrency');
const { runMigrations } = require('../../storage/migrator');

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const backend = hasDb ? selectTestBackend() : { kind: 'skipped: TEST_DATABASE_URL unset' };
const describeDb = hasDb ? describe : describe.skip;
const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'storage', 'migrations');

let handle;

beforeAll(async () => {
  if (!hasDb) return;
  handle = await openTestPool(backend);
  const client = await handle.pool.connect();
  try {
    await runMigrations(client, MIGRATIONS_DIR);
  } finally {
    client.release();
  }
});

afterAll(async () => {
  if (handle) await handle.close();
});

const makeAdapter = () => makePgAdapter(handle.pool);

describeDb(`storage contract [${backend.kind}]`, () => {
  runContractSuite(makeAdapter, PG_CAPS);
});

describeDb(`storage concurrency [${backend.kind}]`, () => {
  runConcurrencySuite(makeAdapter);
});
