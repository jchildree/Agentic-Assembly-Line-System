'use strict';

const { defineWalletContract } = require('./wallet-contract');
const { makeFileHarness } = require('./helpers/wallet-harness-file');

defineWalletContract('file wallet', makeFileHarness);
