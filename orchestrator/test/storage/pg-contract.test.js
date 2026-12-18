'use strict';

const path = require('path');
const { selectTestBackend, openTestPool } = require('./pg-test-env');
const { makePgAdapter, PG_CAPS } = require('./adapters');
const { runContractSuite } = require('./contract');
const { runConcurrencySuite } = require('./concurrency');
const { runMigrations } = require('../../storage/migrator');

const backend = selectTestBackend();
const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'storage', 'migrations');

let handle;

beforeAll(async () => {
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

describe(`storage contract [${backend.kind}]`, () => {
  runContractSuite(makeAdapter, PG_CAPS);
});

describe(`storage concurrency [${backend.kind}]`, () => {
  runConcurrencySuite(makeAdapter);
});
