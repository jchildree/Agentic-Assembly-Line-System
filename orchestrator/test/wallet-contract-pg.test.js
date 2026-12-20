'use strict';

const { defineWalletContract } = require('./wallet-contract');
const { makePgHarness } = require('./helpers/wallet-harness-pg');

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

defineWalletContract('pg wallet', makePgHarness, describeIfDb);
